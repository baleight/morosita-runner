import puppeteer from 'puppeteer-core';
import http from 'node:http';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { startPortal, RECEIVED, RECEIVED2, CONFERME } from './mock-portal.mjs';

import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const PROJ = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
if (!existsSync(`${PROJ}/tools/private-key.jwk`)) {
  console.log('SALTATO: il test e2e ri-firma le ricette e richiede tools/private-key.jwk (solo maintainer).');
  process.exit(0);
}
const WORK = `${tmpdir()}/morosita-e2e`;
const EXT = `${WORK}/ext-test`;
const REPO = `${WORK}/fake-github`;
rmSync(EXT, { recursive: true, force: true }); rmSync(REPO, { recursive: true, force: true });
rmSync(WORK, { recursive: true, force: true });
cpSync(`${PROJ}/extension`, EXT, { recursive: true, filter: (s) => !s.includes('private-key') && !s.includes('node_modules') });
mkdirSync(REPO, { recursive: true }); cpSync(`${PROJ}/recipes`, `${REPO}/recipes`, { recursive: true }); cpSync(`${PROJ}/index.json`, `${REPO}/index.json`);
const m = JSON.parse(readFileSync(`${EXT}/manifest.json`)); m.host_permissions.push('http://localhost/*'); writeFileSync(`${EXT}/manifest.json`, JSON.stringify(m));

const ok = (c, msg) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${msg}`); if (!c) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// finto GitHub (cartella REPO servita staticamente)
const gh = http.createServer((req, res) => { try { const b = readFileSync(REPO + req.url.split('?')[0]); res.writeHead(200); res.end(b); } catch { res.writeHead(404); res.end(); } });
await new Promise((r) => gh.listen(8766, r));
const portal = await startPortal(8765);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', headless: true, pipe: true, enableExtensions: [EXT],
  args: ['--no-sandbox'],
});
const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes('background.js'), { timeout: 15000 });
const extId = new URL(sw.url()).host;
console.log('extension id', extId);

const panel = await browser.newPage();
await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
const send = (type, data = {}) => panel.evaluate((t, d) => chrome.runtime.sendMessage({ type: t, ...d }), type, data);
const state = () => panel.evaluate(async () => (await chrome.storage.session.get('run')).run);

const portalTab = await browser.newPage();
await portalTab.goto('http://localhost:8765/MorosiWeb/ricerca.html');
const tabId = await panel.evaluate(async () => (await chrome.tabs.query({ url: 'http://localhost/*' }))[0].id);

// --- 1. ricette
const recs = await send('getRecipes');
ok(Object.keys(recs).sort().join() === 'comma1,comma1bis,comma1ter', 'tre ricette di fabbrica caricate');

// --- 2. verifica pagina
let h = await send('health', { tabId, recipeId: 'comma1bis' });
console.log('  health 1bis:', Object.entries(h.fields).map(([k, v]) => `${k}:${v.found ? 'ok' : 'KO'}`).join(' '));
ok(h.guard && h.fields.cf.found && h.fields.importo.found && h.fields.ack.found && h.fields.submit.found, 'health 1-bis: form e campi trovati');
h = await send('health', { tabId, recipeId: 'comma1' });
ok(!h.guard, 'health comma1 su pagina 1-bis: guard fallisce (pagina non corretta)');

// --- 3. run completo
const rows = [
  ['0', 'F', 'NONINAD000000001', 'STIPENDIO', '2587', '99'],
  ['1', 'F', 'NONINAD000000002', 'STIPENDIO', '6666', '95'],
  ['2', 'F', 'INAD000000000003', 'STIPENDIO', '1000', '00'],
  ['3', 'F', 'ERR0000000000004', 'STIPENDIO', '5', '5'],
  ['4', 'F', 'NONINAD000000005', 'STIPENDIO', '12', '30'],
];
await send('start', { tabId, recipeId: 'comma1bis', rows, startIdx: 1 });
async function waitStatus(st, ms = 30000) { const t = Date.now(); for (;;) { const s = await state(); if (s?.status === st) return s; if (Date.now() - t > ms) throw new Error(`timeout in attesa di ${st}, stato ${s?.status}\n${JSON.stringify(s?.log?.slice(-6))}`); await sleep(300); } }
let s = await waitStatus('paused');
ok(s.idx === 2 && /INADEMPIENTE/.test(s.reason), `pausa su INADEMPIENTE alla riga 3 (idx=${s.idx}) — "${s.reason.slice(0, 60)}…"`);
ok(RECEIVED.length === 3 && RECEIVED.every((r) => r.ack), 'le prime 3 righe inviate al portale con checkbox ack spuntata');
ok(RECEIVED[0].cf === 'NONINAD000000001' && RECEIVED[0].protocollo === 'STIPENDIO' && RECEIVED[0].importo === '2587,99', `valori compilati corretti: ${JSON.stringify(RECEIVED[0])}`);
await portalTab.goto('http://localhost:8765/MorosiWeb/ricerca.html');
await send('resume');
s = await waitStatus('paused');
ok(s.idx === 3 && /errore/.test(s.reason), `pausa su ERRORE alla riga 4 (idx=${s.idx})`);
await portalTab.goto('http://localhost:8765/MorosiWeb/ricerca.html');
await send('resume');
s = await waitStatus('done');
ok(s.idx === 5 && RECEIVED.length === 5, `ciclo completato, 5 richieste al portale (idx=${s.idx})`);
console.log('  stats', JSON.stringify(s.stats));
ok(s.stats.adempiente === 3 && s.stats.inadempiente === 1 && s.stats.errore === 1, 'conteggi esiti corretti');

// --- 3b. pagina «confermare i dati dei documenti»: conferma automatica e nuova lettura dell'esito
await send('clear');
await portalTab.goto('http://localhost:8765/MorosiWeb/ricerca.html');
await send('start', { tabId, recipeId: 'comma1bis', rows: [['0', 'F', 'CONF000000000001', 'STIPENDIO', '3000', '00'], rows[0]], startIdx: 1 });
s = await waitStatus('done');
ok(CONFERME.length === 1 && s.stats.adempiente === 2 && !s.stats.conferma_dati && s.results.length === 2,
  `conferma dati automatica: esito letto dopo la conferma, nessuna pausa ${JSON.stringify(s.stats)}`);
await send('clear');
CONFERME.length = 0;
await portalTab.goto('http://localhost:8765/MorosiWeb/ricerca.html');
await send('start', { tabId, recipeId: 'comma1bis', rows: [['0', 'F', 'CONFLOOP00000001', 'STIPENDIO', '3000', '00']], startIdx: 1 });
s = await waitStatus('paused');
ok(CONFERME.length === 2 && s.stats.conferma_dati === 1 && /ancora la conferma/.test(s.reason),
  `conferma che si ripete: pausa dopo ${CONFERME.length} tentativi — "${s.reason.slice(0, 70)}…"`);
await send('stop');
await send('clear');

// --- 4. portale cambiato: soggetto.cf -> soggetto.codFisc
portal.close(); const portal2 = await startPortal(8765, 'soggetto.codFisc');
await portalTab.goto('http://localhost:8765/MorosiWeb/ricerca.html');
h = await send('health', { tabId, recipeId: 'comma1bis' });
ok(!h.guard || !h.fields.cf.found, `dopo il cambio sul sito la ricetta segnala il campo cf mancante (cf.found=${h.fields.cf.found})`);
RECEIVED.length = 0;
await send('clear');
await send('start', { tabId, recipeId: 'comma1bis', rows: rows.slice(0, 1), startIdx: 1 });
s = await waitStatus('paused');
ok(/non trovato|Pagina non corretta/.test(s.reason), `il run si ferma con messaggio chiaro: "${s.reason.slice(0, 90)}…"`);
await send('stop');

// --- 5. aggiornamento remoto: ricetta v2 con selettore nuovo
const r2 = JSON.parse(readFileSync(`${REPO}/recipes/comma1bis.json`));
r2.version = '2026.09.19-1';
const swap = (o) => JSON.parse(JSON.stringify(o).replaceAll("input[name='soggetto.cf']", "input[name='soggetto.codFisc']"));
const v2 = swap(r2);
writeFileSync(`${REPO}/recipes/comma1bis.json`, JSON.stringify(v2, null, 2) + '\n');
execFileSync('node', [`${PROJ}/tools/publish.mjs`, REPO]);
await panel.evaluate(() => chrome.storage.local.set({ indexUrl: 'http://localhost:8766/index.json' }));
let u = await send('checkUpdates');
ok(u.updated.length === 1 && /comma1bis/.test(u.updated[0]) && !u.errors.length, `aggiornamento scaricato: ${JSON.stringify(u.updated)} errori=${JSON.stringify(u.errors)}`);
h = await send('health', { tabId, recipeId: 'comma1bis' });
ok(h.guard && h.fields.cf.found, 'con la ricetta v2 il campo cf è di nuovo trovato');
RECEIVED.length = 0;
await send('clear');
await send('start', { tabId, recipeId: 'comma1bis', rows: rows.slice(0, 2), startIdx: 1 });
s = await waitStatus('done');
ok(RECEIVED.length === 2 && RECEIVED[0].cf === 'NONINAD000000001', 'con la ricetta v2 la compilazione funziona sul portale cambiato');

// --- 6. sicurezza: ricetta manomessa / senza firma / hash errato / schema futuro
const good = readFileSync(`${REPO}/recipes/comma1bis.json`, 'utf8');
const tamper = async (label, mutate) => {
  const idx = JSON.parse(readFileSync(`${REPO}/index.json`));
  const e = idx.recipes.find((x) => x.id === 'comma1bis'); e.version = `2026.12.31-${label}`;
  const body = mutate(good, e);
  writeFileSync(`${REPO}/recipes/comma1bis.json`, body);
  writeFileSync(`${REPO}/index.json`, JSON.stringify(idx));
  const r = await send('checkUpdates');
  writeFileSync(`${REPO}/recipes/comma1bis.json`, good);
  return r;
};
let t = await tamper('a', (g) => g.replace('"Verifica"', '"Evil"').replace(/2026\.09\.19-1/, '2026.12.31-a'));
ok(t.errors.some((x) => /hash|firma/.test(x)) && !t.updated.length, `ricetta manomessa rifiutata: ${t.errors[0]}`);
t = await tamper('b', (g, e) => { const o = JSON.parse(g); o.version = e.version; const b = JSON.stringify(o); e.sha256 = require_sha(b); return b; });
ok(t.errors.some((x) => /firma/.test(x)) && !t.updated.length, `ricetta con hash giusto ma NON firmata da me rifiutata: ${t.errors[0]}`);
function require_sha(b) { return execFileSync('sha256sum', { input: b }).toString().split(' ')[0]; }

// --- 7. rollback
await send('rollback', { id: 'comma1bis' });
const recs2 = await send('getRecipes');
ok(recs2.comma1bis.version === '2026.09.18-1', `rollback alla ricetta precedente (${recs2.comma1bis.version})`);
u = await send('checkUpdates');
ok(u.updated.length === 0, 'dopo il rollback la versione difettosa non viene riscaricata');

// --- 8. comma 1 (select tipo soggetto) e comma 1-ter (due checkbox ack)
await send('clear');
await portalTab.goto('http://localhost:8765/MorosiWeb/comma1.html');
h = await send('health', { tabId, recipeId: 'comma1' });
ok(h.guard && h.fields.tipoSoggetto.found && h.fields.cf.found, 'health comma 1: form + select tipo soggetto trovati');
RECEIVED2.length = 0;
const rows1 = [['0', 'G', 'CFG00000000000G1', 'FATT 1', '100', '50'], ['1', 'X', 'CFX0000000000000', 'FATT 2', '1', '1'], ['2', 'F', 'CFF00000000000F3', 'FATT 3', '7', '00']];
await send('start', { tabId, recipeId: 'comma1', rows: rows1, startIdx: 1 });
s = await waitStatus('paused');
ok(s.idx === 1 && /non valido/.test(s.reason), `comma1: tipo 'X' non valido → pausa sulla riga 2: "${s.reason.slice(0, 70)}…"`);
await portalTab.goto('http://localhost:8765/MorosiWeb/comma1.html');
await send('resume');
s = await waitStatus('done');
ok(RECEIVED2.length === 2 && RECEIVED2[0]['soggetto.tipoSoggetto'] === 'G' && RECEIVED2[1]['soggetto.tipoSoggetto'] === 'F' && RECEIVED2[0]['soggetto.importo'] === '100,50', `comma1: select G/F e importo compilati ${JSON.stringify(RECEIVED2.map((r) => [r['soggetto.tipoSoggetto'], r['soggetto.importo']]))}`);

await send('clear');
await portalTab.goto('http://localhost:8765/MorosiWeb/comma1ter.html');
RECEIVED2.length = 0;
await send('start', { tabId, recipeId: 'comma1ter', rows: [rows1[0]], startIdx: 1 });
s = await waitStatus('done');
ok(s.stats.adempiente === 1 && RECEIVED2[0].ackUno && RECEIVED2[0].ackDue, 'comma1-ter: entrambe le checkbox ack spuntate, esito non inadempiente');

await browser.close(); gh.close(); portal2.close();
console.log(process.exitCode ? 'ESITO: FALLITO' : 'ESITO: TUTTO OK');
