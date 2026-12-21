import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  codiceFiscaleValido, controllaRighe, formatEuro, generaIrmeqs, generaRigheRunner, generaScartati, leggiCoge,
  nomeIrmeqs, parseContatore, riconosciFormato, sogliaImporto, decodeLatin1,
} from '../extension/lib/coge.js';
import { parseCsv } from '../extension/lib/util.js';

const fx = (nome) => new Uint8Array(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url)));
const dec = (bytes) => decodeLatin1(bytes);

// Coppie (file COGE di origine, file IRMEQS che il convertitore Python ha prodotto con tipologia 2).
const COPPIE = [
  ['File_Massivo12051130401370671047.txt', 'IRMEQS20260000000009.txt'],
  ['File_Massivo10821246374280458677.txt', 'IRMEQS20260000000010.txt'],
];

/** Record sintetici da 300 caratteri per i casi limite. */
const rma = (ident = 'IRMEQS20260000000007', data = '20261009') => `RMA0000001${ident}${data}R01`.padEnd(300);
const rmd = (n, cf, importo, { tipo = '1', id = '2026000001' } = {}) =>
  `RMD${String(n).padStart(7, '0')}0000001${tipo}${cf.padEnd(16)}${id.padStart(15)}${String(importo).padStart(15)}`.padEnd(300);
const rmz = (n, ident = 'IRMEQS20260000000007', data = '20261009') =>
  `RMZ${String(n).padStart(7, '0')}${ident}${data}${String(n).padStart(7, '0')}`.padEnd(300);
const file = (...recs) => recs.join('\r\n');
const CF_OK = 'RSSMRA85T10A562S';

test('riconosciFormato: capisce dal contenuto che file è stato scelto', () => {
  const b = (s) => new TextEncoder().encode(s);
  for (const nome of COPPIE.flat()) assert.equal(riconosciFormato(fx(nome), nome), 'coge', nome);
  assert.equal(riconosciFormato(b(file(rma(), rmd(2, CF_OK, 100000), rmz(3))), 'qualsiasi.csv'), 'coge');
  assert.equal(riconosciFormato(b(`\r\n${rmd(2, CF_OK, 100000)}`), 'senza-testa.txt'), 'coge'); // poi leggiCoge segnala la struttura
  assert.equal(riconosciFormato(b(`0,F,${CF_OK},STIPENDIO,2587,99\n1,G,01234567890,FATTURA,100,00`), 'righe.csv'), 'csv');
  assert.equal(riconosciFormato(b(`﻿0;F;${CF_OK};STIPENDIO;2587;99`), 'righe.txt'), 'csv');
  assert.equal(riconosciFormato(b('RMA non è un record'), 'testo.txt'), 'csv');
  assert.equal(riconosciFormato(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]), 'senza-estensione'), 'xlsx');
  assert.equal(riconosciFormato(b('qualcosa'), 'Fornitori.XLSX'), 'xlsx');
  assert.equal(riconosciFormato(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1]), 'vecchio.xls'), 'xls');
  assert.equal(riconosciFormato(new Uint8Array(0), 'vuoto.txt'), 'vuoto');
  assert.equal(riconosciFormato(b(' \r\n\r\n'), 'spazi.txt'), 'vuoto');
});

for (const [src, atteso] of COPPIE) {
  test(`${src}: l'output IRMEQS è identico, byte per byte, a quello del convertitore Python`, () => {
    const l = leggiCoge(fx(src));
    assert.ok(l.ok, l.errori.join('; '));
    const r = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: l.testata.contatore });
    assert.ok(r.ok);
    assert.equal(r.nomeFile, atteso);
    assert.deepEqual(r.contenuto, fx(atteso));
  });
}

test('primo RMD del vecchio campione (…0002): atteso del test del convertitore Python', () => {
  const l = leggiCoge(fx('File_Massivo7869970300016158221.txt'));
  const r = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: 2 });
  assert.equal(r.nomeFile, 'IRMEQS20260000000002.txt');
  assert.equal(r.righe[1], `RMD000000200000011TSTFKE76E17H501X     2026900080000000000173333${'2'}${' '.repeat(235)}`);
});

test('formato: record da 300, CRLF, nessun newline finale, solo ASCII, flag in pos. 65', () => {
  const l = leggiCoge(fx('File_Massivo12051130401370671047.txt'));
  const r = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: 9 });
  const b = r.contenuto;
  assert.equal(r.righe.length, 80);
  assert.ok(r.righe.every((x) => x.length === 300));
  assert.equal(b.length, 300 * 80 + 2 * 79);
  assert.ok(b.every((x) => x < 128));
  const testo = dec(b);
  assert.ok(!testo.endsWith('\n'));
  assert.equal(testo.split('\r\n').length, 80);
  for (const x of r.righe.filter((y) => y.startsWith('RMD'))) {
    assert.equal(x[64], '2');
    assert.equal(x.slice(65), ' '.repeat(235));
    assert.match(x.slice(49, 64), /^\d{15}$/);
  }
});

test('contatore scelto (20): nome file, testa e coda cambiano, il resto resta uguale', () => {
  const l = leggiCoge(fx('File_Massivo12051130401370671047.txt'));
  const r9 = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: 9 });
  const r20 = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: '20' });
  assert.equal(r20.nomeFile, 'IRMEQS20260000000020.txt');
  assert.equal(r20.righe[0].slice(10, 30), 'IRMEQS20260000000020');
  assert.equal(r20.righe.at(-1).slice(10, 30), 'IRMEQS20260000000020');
  assert.deepEqual(r20.righe.map((x) => x.replace('IRMEQS20260000000020', 'IRMEQS20260000000009')), r9.righe);
});

test('contatore: valori non validi vengono rifiutati, nulla viene generato', () => {
  const l = leggiCoge(fx('File_Massivo10821246374280458677.txt'));
  for (const c of [0, -3, 1.5, 'abc', '', null, 10000000000, '12345678901']) {
    const r = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: c });
    assert.equal(r.ok, false, `contatore ${c}`);
    assert.ok(r.errori.some((e) => /Contatore/.test(e)));
    assert.equal(r.contenuto.length, 0);
  }
  assert.equal(parseContatore('0000000020'), 20);
  assert.equal(parseContatore(9999999999), 9999999999);
  assert.equal(nomeIrmeqs('2026', 9), 'IRMEQS20260000000009.txt');
});

test('tipologia non valida o nessuna riga selezionata: errore, niente file', () => {
  const l = leggiCoge(fx('File_Massivo10821246374280458677.txt'));
  assert.equal(generaIrmeqs(l.righe, l.testata, { tipologia: '9', contatore: 5 }).ok, false);
  const vuoto = generaIrmeqs([], l.testata, { tipologia: '2', contatore: 5 });
  assert.equal(vuoto.ok, false);
  assert.ok(vuoto.errori.some((e) => /Nessuna riga/.test(e)));
});

test('tipologia vuota (comma 1) e 1 (comma 1-bis): il flag finisce in pos. 65', () => {
  const l = leggiCoge(fx('File_Massivo10821246374280458677.txt'));
  assert.equal(generaIrmeqs(l.righe, l.testata, { tipologia: ' ', contatore: 5 }).righe[1][64], ' ');
  assert.equal(generaIrmeqs(l.righe, l.testata, { tipologia: '1', contatore: 5 }).righe[1][64], '1');
});

test('esclusione di righe: progressivi consecutivi, coda coerente, importi invariati', () => {
  const l = leggiCoge(fx('File_Massivo12051130401370671047.txt'));
  const tenute = l.righe.filter((_, i) => i % 3 !== 0); // ne toglie una ogni tre
  const r = generaIrmeqs(tenute, l.testata, { tipologia: '2', contatore: 9 });
  assert.equal(r.righe.length, tenute.length + 2);
  r.righe.forEach((x, i) => assert.equal(x.slice(3, 10), String(i + 1).padStart(7, '0'), `record ${i + 1}`));
  const z = r.righe.at(-1);
  assert.equal(z.slice(30, 38), l.testata.dataCreazione);
  assert.equal(z.slice(38, 45), String(tenute.length + 2).padStart(7, '0'));
  assert.deepEqual(r.righe.slice(1, -1).map((x) => x.slice(18, 34)), tenute.map((x) => x.cfRaw));
  assert.deepEqual(r.righe.slice(1, -1).map((x) => Number(x.slice(49, 64))), tenute.map((x) => x.importoCent));
});

test('file degli scartati: è un COGE valido, reimportabile, con i record originali', () => {
  const l = leggiCoge(fx('File_Massivo12051130401370671047.txt'));
  const scartate = [l.righe[2], l.righe[5], l.righe[40]];
  const s = generaScartati(scartate, l.testata);
  assert.equal(s.nomeFile, 'File_Massivo_scartati_0000000009.txt');
  assert.ok(dec(s.contenuto).split('\r\n').every((x) => x.length === 300));
  const re = leggiCoge(s.contenuto);
  assert.ok(re.ok, re.errori.join('; '));
  assert.equal(re.righe.length, 3);
  assert.deepEqual(re.righe.map((x) => [x.cf, x.idPagamento, x.importoCent]), scartate.map((x) => [x.cf, x.idPagamento, x.importoCent]));
  assert.equal(re.testata.ident, l.testata.ident);
  // B rinumerato, tutto il resto del record RMD identico all'originale
  re.righe.forEach((x, i) => {
    assert.equal(x.rmd.slice(3, 10), String(i + 2).padStart(7, '0'));
    assert.equal(x.rmd.slice(10), scartate[i].rmd.slice(10));
  });
  // ...e si può convertire di nuovo, ad esempio con un altro contatore
  assert.ok(generaIrmeqs(re.righe, re.testata, { tipologia: '1', contatore: 21 }).ok);
  assert.equal(generaScartati([], l.testata), null);
});

test('righe per il runner: struttura 0,F,CF,STIPENDIO,2587,99', () => {
  const l = leggiCoge(fx('File_Massivo7869970300016158221.txt'));
  const { righe, csv } = generaRigheRunner(l.righe, 'STIPENDIO');
  assert.deepEqual(righe[0], ['0', 'F', 'TSTFKE76E17H501X', 'STIPENDIO', '1733', '33']);
  assert.deepEqual(righe.at(-1).slice(0, 4), [String(l.righe.length - 1), 'F', l.righe.at(-1).cf, 'STIPENDIO']);
  // la stringa è leggibile dal parser CSV del runner e restituisce le stesse colonne
  assert.deepEqual(parseCsv(csv), righe);
});

test('righe per il runner: centesimi a due cifre, persona giuridica = G, etichetta ripulita', () => {
  const dati = file(rma(), rmd(2, CF_OK, 258705), rmd(3, '12345678901', 300000, { tipo: '2' }), rmz(4));
  const l = leggiCoge(dati);
  const { righe } = generaRigheRunner(l.righe, 'FATTURA, n.1;');
  assert.deepEqual(righe[0], ['0', 'F', CF_OK, 'FATTURA  n.1', '2587', '05']);
  assert.deepEqual(righe[1], ['1', 'G', '12345678901', 'FATTURA  n.1', '3000', '00']);
});

/* ------------------------------------------------------------ controlli righe */

test('codice fiscale: carattere di controllo', () => {
  assert.equal(codiceFiscaleValido('RSSMRA85T10A562S'), true);
  assert.equal(codiceFiscaleValido('rssmra85t10a562s'), true);
  assert.equal(codiceFiscaleValido('RSSMRA85T10A562X'), false);
  assert.equal(codiceFiscaleValido('TROPPOCORTO'), false);
});

test('soglie per tipologia', () => {
  assert.equal(sogliaImporto(292623, '2'), null);
  assert.match(sogliaImporto(500001, '2'), /oltre 5\.000/);
  assert.equal(sogliaImporto(500000, '2'), null);
  assert.match(sogliaImporto(250000, '1'), /2\.500/);
  assert.equal(sogliaImporto(250001, '1'), null);
  assert.match(sogliaImporto(500000, ' '), /5\.000/);
  assert.equal(sogliaImporto(500001, ' '), null);
  assert.equal(formatEuro(258799), '2.587,99');
  assert.equal(formatEuro(5), '0,05');
});

test('controllaRighe: importo oltre 5.000 € con comma 1-ter viene segnalato (e solo quello)', () => {
  const l = leggiCoge(file(rma(), rmd(2, CF_OK, 499999), rmd(3, CF_OK, 500001), rmd(4, CF_OK, 700000), rmz(5)));
  const p = controllaRighe(l.righe, '2');
  assert.deepEqual(p.map((x) => x.map((y) => y.codice)), [[], ['soglia'], ['soglia']]);
  assert.match(p[1][0].msg, /5\.000,01/);
});

test('controllaRighe: CF non valido, importo zero, tipo soggetto non valido', () => {
  const l = leggiCoge(file(rma(), rmd(2, 'RSSMRA85T10A562X', 100000), rmd(3, CF_OK, 0), rmd(4, CF_OK, 100000, { tipo: '7' }), rmz(5)));
  const p = controllaRighe(l.righe, '2');
  assert.deepEqual(p[0].map((y) => y.codice), ['cf']);
  assert.deepEqual(p[1].map((y) => y.codice), ['importo_zero']);
  assert.deepEqual(p[2].map((y) => y.codice), ['tipo_soggetto']);
});

test('controllaRighe: comma 1-bis richiede persona fisica con CF di 16 caratteri', () => {
  const l = leggiCoge(file(rma(), rmd(2, CF_OK, 300000), rmd(3, '12345678901', 300000, { tipo: '2' }), rmz(4)));
  const p = controllaRighe(l.righe, '1');
  assert.deepEqual(p[0], []);
  assert.deepEqual(p[1].map((y) => y.codice), ['tipologia_pf']);
  // con il comma 1-ter la stessa persona giuridica è accettata
  assert.deepEqual(controllaRighe(l.righe, '2')[1], []);
});

test('i file di esempio non hanno problemi con il comma 1-ter, e con 1-bis segnalano gli importi ≤ 2.500 €', () => {
  const l = leggiCoge(fx('File_Massivo12051130401370671047.txt'));
  assert.ok(controllaRighe(l.righe, '2').every((x) => x.length === 0));
  const bis = controllaRighe(l.righe, '1');
  assert.equal(bis.filter((x) => x.length).length, l.righe.filter((x) => x.importoCent <= 250000).length);
  assert.ok(bis.flat().every((x) => x.codice === 'soglia'));
});

/* -------------------------------------------------------------- errori e input */

test('record non da 300 caratteri: errore bloccante', () => {
  const l = leggiCoge(`${rma()}\r\nRMDcorto\r\n${rmz(3)}`);
  assert.equal(l.ok, false);
  assert.ok(l.errori.some((e) => /lunghezza/.test(e)));
});

test('file senza RMA/RMZ, vuoto, senza dettaglio, con record sconosciuto', () => {
  assert.equal(leggiCoge('').ok, false);
  assert.ok(leggiCoge(file(rmd(2, CF_OK, 1000), rmz(3))).errori.some((e) => /RMA/.test(e)));
  assert.ok(leggiCoge(file(rma(), rmd(2, CF_OK, 1000))).errori.some((e) => /RMZ/.test(e)));
  assert.ok(leggiCoge(file(rma(), rmz(2))).errori.some((e) => /Nessun record RMD/.test(e)));
  assert.ok(leggiCoge(file(rma(), 'XYZ'.padEnd(300), rmz(3))).errori.some((e) => /sconosciuto/.test(e)));
});

test('input con LF, con newline finale e come stringa: stesso risultato', () => {
  const crlf = leggiCoge(fx('File_Massivo10821246374280458677.txt'));
  const testo = dec(fx('File_Massivo10821246374280458677.txt'));
  const lf = leggiCoge(`${testo.replace(/\r\n/g, '\n')}\n`);
  assert.ok(lf.ok);
  assert.deepEqual(lf.righe.map((x) => x.rmd), crlf.righe.map((x) => x.rmd));
  assert.deepEqual(lf.testata, crlf.testata);
});

test('testata: contatore, anno e data letti dal file', () => {
  const t = leggiCoge(fx('File_Massivo12051130401370671047.txt')).testata;
  assert.equal(t.ident, 'IRMEQS20260000000009');
  assert.equal(t.anno, '2026');
  assert.equal(t.contatore, 9);
  assert.equal(t.dataCreazione, '20261009');
  assert.equal(t.versione, 'R01');
});

test('caratteri non ASCII in uscita diventano "?" con avviso', () => {
  const l = leggiCoge(file(rma(), rmd(2, CF_OK, 100000, { id: 'perché' }), rmz(3)));
  const r = generaIrmeqs(l.righe, l.testata, { tipologia: '2', contatore: 1 });
  assert.ok(r.ok);
  assert.ok(r.contenuto.every((x) => x < 128));
  assert.ok(r.avvisi.some((a) => /non-ASCII/.test(a)));
});
