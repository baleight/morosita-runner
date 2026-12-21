import test from 'node:test';
import assert from 'node:assert/strict';
import { controllaRighe, generaIrmeqs, generaRigheRunner } from '../extension/lib/coge.js';
import { creaTestata, importoInCentesimi, leggiFornitori } from '../extension/lib/fornitori.js';
import { leggiXlsx } from '../extension/lib/xlsx.js';

/* ---- costruzione di un .xlsx minimo (ZIP senza compressione) ---- */
const enc = new TextEncoder();
function zipStored(files) {
  const parti = [];
  const centrali = [];
  let offset = 0;
  const u16 = (n) => [n & 255, (n >> 8) & 255];
  const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const [nome, testo] of Object.entries(files)) {
    const n = enc.encode(nome);
    const d = enc.encode(testo);
    const loc = [...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0), ...n, ...d];
    centrali.push([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...n]);
    parti.push(loc);
    offset += loc.length;
  }
  const cen = centrali.flat();
  const eocd = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(centrali.length), ...u16(centrali.length), ...u32(cen.length), ...u32(offset), ...u16(0)];
  return new Uint8Array([...parti.flat(), ...cen, ...eocd]);
}

const CAB = ['N. Documento', 'Anno', 'Business Partner', 'Codice Fiscale', 'Partita IVA', 'Totale importi dettaglio', 'Attivo'];
const celleInline = (r, valori) => valori.map((v, i) => `<c r="${String.fromCharCode(65 + i)}${r}" t="inlineStr"><is><t>${v}</t></is></c>`).join('');
const foglioInline = (righe) => `<worksheet><sheetData>${righe.map((v, i) => `<row r="${i + 1}">${celleInline(i + 1, v)}</row>`).join('')}</sheetData></worksheet>`;
const xlsxInline = (righe) => zipStored({ 'xl/worksheets/sheet1.xml': foglioInline(righe) });

test('leggiXlsx: celle inlineStr, entità XML e celle vuote', async () => {
  const { righe } = await leggiXlsx(xlsxInline([['A &amp; B', '', 'x'], ['1', '2', '3']]));
  assert.deepEqual(righe, [['A & B', '', 'x'], ['1', '2', '3']]);
});

test('leggiXlsx: sharedStrings e numeri (mantiene la stringa originale)', async () => {
  const sst = '<sst><si><t>Importo</t></si><si><r><t>Ro</t></r><r><t>ssi</t></r></si></sst>';
  const foglio = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>'
    + '<row r="2"><c r="A2"><v>416367.62</v></c><c r="B2"/><c r="C2"><v>9950.0</v></c></row></sheetData></worksheet>';
  const z = zipStored({ 'xl/sharedStrings.xml': sst, 'xl/worksheets/sheet1.xml': foglio });
  const { righe } = await leggiXlsx(z);
  assert.deepEqual(righe, [['Importo', '', 'Rossi'], ['416367.62', '', '9950.0']]);
});

test('leggiXlsx: un file che non è uno ZIP dà errore chiaro', async () => {
  await assert.rejects(() => leggiXlsx(new Uint8Array(100)), /xlsx valido/);
});

test('importoInCentesimi: punto, virgola italiana, decimali lunghi, non numerico', () => {
  assert.equal(importoInCentesimi('9950.0'), 995000);
  assert.equal(importoInCentesimi('416367.62'), 41636762);
  assert.equal(importoInCentesimi('1231258.1'), 123125810);
  assert.equal(importoInCentesimi('1.234,56'), 123456);
  assert.equal(importoInCentesimi('10.005'), 1001); // arrotonda
  assert.equal(importoInCentesimi('abc'), null);
  assert.equal(importoInCentesimi(''), null);
});

test('leggiFornitori: mappa le colonne per nome, tipo soggetto, id a destra, note CF≠P.IVA', () => {
  const m = [CAB,
    ['2026020072', '2026', 'ACME SRL', '99999999990', '99999999990', '9950.0', 'Si'],
    ['2026020078', '2026', 'BETA SPA', '99999999991', '99999999992', '11860.13', 'Si'],
    ['2026020099', '2026', 'ROSSI', 'RSSMRA85T10A562S', '', '1000', 'No']];
  const l = leggiFornitori(m, { oggi: '20261105' });
  assert.ok(l.ok);
  assert.equal(l.righe.length, 3);
  const [a, b, c] = l.righe;
  assert.equal(a.tipoSogg, '2');
  assert.equal(a.importoCent, 995000);
  assert.equal(a.idRaw, '     2026020072');
  assert.equal(a.note, '');
  assert.match(b.note, /diverso dalla partita IVA \(99999999992\)/);
  assert.equal(c.tipoSogg, '1');
  assert.match(c.note, /non attiva/);
  assert.equal(l.testata.anno, '2026');
  assert.equal(l.tipologiaSuggerita, null); // importi misti (sopra e sotto 5.000 €) → nessun suggerimento
});

test('leggiFornitori: intestazioni mancanti = errore bloccante', () => {
  const l = leggiFornitori([['Foo', 'Bar'], ['1', '2']]);
  assert.equal(l.ok, false);
  assert.match(l.errori[0], /N\. Documento.*Codice Fiscale.*Totale importi dettaglio/);
});

test('controllaRighe segnala le note delle righe da xlsx', () => {
  const l = leggiFornitori([CAB, ['2026020078', '2026', 'BETA SPA', '99999999991', '99999999992', '11860.13', 'Si']], { oggi: '20261105' });
  const p = controllaRighe(l.righe, ' ');
  assert.deepEqual(p[0].map((x) => x.codice), ['nota']);
});

test('IRMEQS da xlsx: record da 300, CRLF, nessun newline finale, nome dal contatore', () => {
  const l = leggiFornitori([CAB,
    ['2026020072', '2026', 'ACME SRL', '99999999990', '99999999990', '9950.0', 'Si'],
    ['2026020073', '2026', 'GAMMA SRL', '99999999993', '99999999993', '12688.0', 'Si']], { oggi: '20261105' });
  const testata = creaTestata({ anno: '2026', contatore: 21, dataCreazione: '20261105' });
  const r = generaIrmeqs(l.righe, testata, { tipologia: ' ', contatore: 21 });
  assert.ok(r.ok, r.errori.join());
  assert.equal(r.nomeFile, 'IRMEQS20260000000021.txt');
  assert.equal(r.righe.length, 4);
  assert.ok(r.righe.every((x) => x.length === 300));
  assert.ok(!r.testo.endsWith('\n'));
  assert.equal(r.testo.split('\r\n').length, 4);
  const rmdRec = r.righe[1];
  assert.equal(rmdRec.slice(0, 3), 'RMD');
  assert.equal(rmdRec[17], '2');
  assert.equal(rmdRec.slice(18, 34), '99999999990     ');
  assert.equal(rmdRec.slice(34, 49), '     2026020072');
  assert.equal(rmdRec.slice(49, 64), '000000000995000');
  assert.equal(rmdRec[64], ' '); // comma 1 = flag vuoto
  assert.equal(r.righe[3].slice(0, 3), 'RMZ');
});

test('righe runner da xlsx: G, codice fiscale, FATTURA, euro e centesimi', () => {
  const l = leggiFornitori([CAB, ['2026020072', '2026', 'ACME SRL', '99999999990', '99999999990', '9950.0', 'Si']], { oggi: '20261105' });
  assert.deepEqual(generaRigheRunner(l.righe, 'FATTURA').righe[0], ['0', 'G', '99999999990', 'FATTURA', '9950', '00']);
});
