// Sito di prova del portale Morosità (SOLO per testare l'estensione, nessun dato reale).
// Usa le due pagine reali salvate: form.html (form 48-bis comma 1-bis) e dopo-verifica.html (esito).
// Avvio:  node sito-prova/server.mjs   →   http://localhost:8765/MorosiWeb/ricerca.html
//
// Esiti simulati (deterministici sul codice fiscale, così i risultati sono ripetibili):
//   • somma dei caratteri del CF divisibile per 10  → SOGGETTO INADEMPIENTE  (l'estensione va in pausa)
//   • somma dei caratteri del CF ≡ 3 (mod 23)       → errore del portale      (l'estensione va in pausa)
//   • checkbox "Accetto" non spuntata               → errore del portale
//   • tutto il resto                                → SOGGETTO NON INADEMPIENTE (avanza da sola)
import http from 'node:http';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.PORT || 8765);
const read = (f) => readFileSync(new URL(f, import.meta.url)).toString('latin1'); // pagine in Windows-1252
const FORM = read('form.html');
const DOPO = read('dopo-verifica.html');
const received = [];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sum = (cf) => [...cf].reduce((a, c) => a + c.charCodeAt(0), 0);
const esito = (cf, ack) => (!ack ? 'errore-ack' : !cf || cf.length < 11 ? 'errore-cf' : sum(cf) % 10 === 0 ? 'inadempiente' : sum(cf) % 23 === 3 ? 'errore-cf' : 'adempiente');

function formConErrore(msg) {
  return FORM.replace(/(id="aazone\.aaErrors">)([\s\S]*?)(<!-- @end of zone \[aaErrors\]@ -->)/,
    `$1<div style="color:#b00;font-weight:bold;padding:6px">Sono stati rilevati degli errori: ${esc(msg)}</div>$3`);
}

function esitoPage(kind, { cf, importo, protocollo }) {
  let html = DOPO.replace('https://www.entrateriscossione.it/MorosiWeb/dettagliMorositaAction.do', '/MorosiWeb/dettagliMorositaAction.do');
  let n = 0;
  html = html.replace(/(<span class="cncValue">)[\s\S]*?(<\/span>)/g, (_, a, b) => `${a}${esc([cf, importo, protocollo][n++] ?? '')}${b}`);
  if (kind === 'inadempiente') {
    html = html.replace('<div class="thCentered">SOGGETTO NON INADEMPIENTE</div>',
      '<div class="thCentered">SOGGETTO INADEMPIENTE</div><table width="100%" border="1"><tr><td>Agente della riscossione</td><td>ENTE DI PROVA</td></tr><tr><td>Importo debito</td><td>9.999,99</td></tr></table>');
  }
  return html;
}

const logPage = () => `<!doctype html><meta charset="utf-8"><title>Sito di prova</title>
<body style="font:14px system-ui;margin:2rem;max-width:900px">
<h2>Sito di prova — Morosità (48-bis)</h2>
<p><a href="/MorosiWeb/ricerca.html">Apri il form di ricerca (comma 1-bis)</a> · Richieste ricevute: <b>${received.length}</b></p>
<table border="1" cellpadding="4" cellspacing="0"><tr><th>#</th><th>CF</th><th>Id pagamento</th><th>Importo</th><th>Accetto</th><th>Esito</th></tr>
${received.slice(-60).reverse().map((r, i) => `<tr><td>${received.length - i}</td><td>${esc(r.cf)}</td><td>${esc(r.protocollo)}</td><td>${esc(r.importo)}</td><td>${r.ack ? 'sì' : 'NO'}</td><td>${r.esito}</td></tr>`).join('')}
</table><meta http-equiv="refresh" content="3"></body>`;

http.createServer((req, res) => {
  const send = (body, type = 'text/html; charset=windows-1252', code = 200) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(typeof body === 'string' ? Buffer.from(body, 'latin1') : body);
  };
  const path = req.url.split('?')[0];
  if (path === '/' || path === '/log') return send(Buffer.from(logPage(), 'utf8'), 'text/html; charset=utf-8');
  if (path === '/MorosiWeb/ricerca.html') return send(FORM);
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const q = new URLSearchParams(body);
      if (path.endsWith('ricercaMorositaStipendiAction.do')) {
        const d = { cf: (q.get('soggetto.cf') || '').trim(), protocollo: q.get('soggetto.protocollo') || '', importo: q.get('soggetto.importo') || '', ack: q.getAll('ackStipendiSalari').includes('on') };
        const e = esito(d.cf, d.ack);
        received.push({ ...d, esito: e });
        console.log(`#${received.length} ${d.cf} ${d.protocollo} ${d.importo} ack=${d.ack} → ${e}`);
        if (e === 'errore-ack') return send(formConErrore("Per procedere è necessario accettare la dichiarazione."));
        if (e === 'errore-cf') return send(formConErrore('Codice fiscale non valido o non presente in anagrafe.'));
        return send(esitoPage(e, d));
      }
      if (path.endsWith('dettagliMorositaAction.do')) { res.writeHead(303, { location: '/MorosiWeb/ricerca.html' }); return res.end(); }
      return send('nope', 'text/plain', 404);
    });
    return;
  }
  return send('non trovato', 'text/plain', 404);
}).listen(PORT, () => console.log(`Sito di prova su http://localhost:${PORT}/MorosiWeb/ricerca.html   (log: http://localhost:${PORT}/)`));
