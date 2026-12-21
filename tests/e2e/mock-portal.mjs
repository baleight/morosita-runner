import http from 'node:http';
import { readFileSync } from 'node:fs';
export const RECEIVED = [];
export const RECEIVED2 = [];
const HTML = readFileSync(new URL('../../dev/sito-prova/form.html', import.meta.url));
const page = (body) => Buffer.from(`<!DOCTYPE html><html><head><title>Rilevazione Morosita</title></head><body>${body}</body></html>`);
export const CONFERME = [];
// Pagina intermedia del portale: chiede di confermare i dati dei documenti prima dell'esito.
// latin1: la pagina è servita come windows-1252, come il portale vero ("è" deve arrivare intatta).
const conferma = (cf) => Buffer.from(page(`<p>Per terminare l' inserimento della richiesta è necessario confermare i dati dei documenti</p>
  <form method="post" action="/MorosiWeb/confermaDati.do?cf=${encodeURIComponent(cf)}"><input type="submit" value="Conferma"></form>`).toString('utf8'), 'latin1');
export function startPortal(port, renameCf) {
  let html = HTML;
  if (renameCf) html = Buffer.from(HTML.toString('latin1').replaceAll('soggetto.cf', renameCf), 'latin1');
  const srv = http.createServer((req, res) => {
    const send = (buf, type = 'text/html; charset=windows-1252') => { res.writeHead(200, { 'content-type': type }); res.end(buf); };
    if (req.url.startsWith('/MorosiWeb/ricerca.html')) return send(html);
    if (req.url === '/__received') return send(JSON.stringify(RECEIVED), 'application/json');
    if (req.method === 'POST' && req.url.includes('ricercaMorositaStipendiAction')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const q = new URLSearchParams(body);
        const ack = q.getAll('ackStipendiSalari').includes('on');
        const cf = q.get(renameCf || 'soggetto.cf') || '';
        RECEIVED.push({ cf, protocollo: q.get('soggetto.protocollo'), importo: q.get('soggetto.importo'), ack });
        const nuova = '<form name="dettagliMorositaForm" method="get" action="/MorosiWeb/ricerca.html"><input type="submit" name="bottoneSubmit" value="Nuova Ricerca"></form>';
        if (!ack) return send(page('<div id="aazone.aaErrors">Sono stati rilevati degli errori: accettare</div>'));
        if (cf.startsWith('ERR')) return send(page('<div id="aazone.aaErrors">Codice fiscale errato</div>'));
        if (cf.startsWith('CONF')) return send(conferma(cf));
        if (cf.startsWith('INAD')) return send(page(`<div class="thCentered">SOGGETTO INADEMPIENTE</div>${nuova}`));
        return send(page(`<div class="thCentered">SOGGETTO NON INADEMPIENTE</div>${nuova}`));
      });
      return;
    }
    if (req.method === 'POST' && req.url.startsWith('/MorosiWeb/confermaDati.do')) {
      const cf = new URL(req.url, 'http://x').searchParams.get('cf') || '';
      CONFERME.push(cf);
      req.resume();
      // CONFLOOP: il portale continua a chiedere la conferma (il runner deve fermarsi dopo pochi tentativi).
      if (cf.startsWith('CONFLOOP')) return send(conferma(cf));
      return send(page('<div class="thCentered">SOGGETTO NON INADEMPIENTE</div><form name="dettagliMorositaForm" method="get" action="/MorosiWeb/ricerca.html"><input type="submit" name="bottoneSubmit" value="Nuova Ricerca"></form>'));
    }
    const m = /^\/MorosiWeb\/(comma1|comma1ter)\.html/.exec(req.url);
    if (m) {
      const ter = m[1] === 'comma1ter';
      const fname = ter ? 'ricercaMorositaTerForm' : 'ricercaMorositaForm';
      return send(page(`<form name="${fname}" method="post" action="/MorosiWeb/generic.do?back=${m[1]}">
        <select name="soggetto.tipoSoggetto"><option value="">--</option><option value="F">Persona Fisica</option><option value="G">Persona Giuridica</option></select>
        <input type="text" name="soggetto.cf"><input type="text" name="soggetto.protocollo"><input type="text" name="soggetto.importo">
        ${ter ? '<input type="checkbox" id="ackUno" name="ackUno"><input type="checkbox" id="ackDue" name="ackDue">' : ''}
        <input type="submit" value="Verifica"></form>`));
    }
    if (req.method === 'POST' && req.url.startsWith('/MorosiWeb/generic.do')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const q = Object.fromEntries(new URLSearchParams(body));
        RECEIVED2.push(q);
        const back = new URL(req.url, 'http://x').searchParams.get('back');
        if (back === 'comma1ter' && !(q.ackUno && q.ackDue)) return send(page('<div id="aazone.aaErrors">Sono stati rilevati degli errori</div>'));
        return send(page(`<div class="thCentered">SOGGETTO NON INADEMPIENTE</div><form name="dettagliMorositaForm" method="get" action="/MorosiWeb/${back}.html"><input type="submit" name="bottoneSubmit" value="Nuova Ricerca"></form>`));
      });
      return;
    }
    res.writeHead(404); res.end('nope');
  });
  return new Promise((r) => srv.listen(port, () => r(srv)));
}
