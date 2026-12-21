import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { buildValues, compareVersions, fillTemplate, matchSite, parseCsv, sha256Hex, validateRecipe, verifySignature } from '../extension/lib/util.js';
import { PUBLIC_KEY } from '../extension/lib/pubkey.js';

test('parseCsv: righe stile EQUITALIA, BOM, righe vuote, CRLF', () => {
  const rows = parseCsv('﻿0,F,AAAAAA00A00A000A,STIPENDIO,2587,99\r\n\r\n1,G,12345678901,FATTURA 7,6666,95\n');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['0', 'F', 'AAAAAA00A00A000A', 'STIPENDIO', '2587', '99']);
  assert.equal(rows[1][2], '12345678901');
});
test('parseCsv: separatore ; e virgolette', () => {
  assert.deepEqual(parseCsv('0;F;"A;B";X;2587,99')[0], ['0', 'F', 'A;B', 'X', '2587,99']);
});
test('buildValues replica !COLn (1-based) e importo = COL5,COL6', () => {
  const cols = { tipo: 2, cf: 3, protocollo: 4, importoInt: 5, importoDec: 6 };
  const v = buildValues(['0', 'F', 'CF', 'STIP', '2587', '99'], cols, 4);
  assert.equal(v.tipo, 'F'); assert.equal(v.cf, 'CF'); assert.equal(v.importo, '2587,99'); assert.equal(v.riga, '4');
  assert.equal(fillTemplate('{importoInt},{importoDec} {x}', v), '2587,99 ');
});
test('compareVersions numerico', () => {
  assert.ok(compareVersions('2026.09.18-10', '2026.09.18-2') > 0);
  assert.ok(compareVersions('2026.09.18-1', '2026.09.19-1') < 0);
});
test('matchSite', () => {
  assert.ok(matchSite('https://portale.example.it/MorosiWeb/accessoAction.do', ['https://*/MorosiWeb/*']));
  assert.ok(matchSite('http://localhost:8765/MorosiWeb/x.html', ['http://localhost/MorosiWeb/*']));
  assert.ok(!matchSite('https://evil.example/other', ['https://*/MorosiWeb/*']));
});
test('le ricette pubblicate sono valide, hash e firma corretti', async () => {
  const dir = new URL('../', import.meta.url);
  const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8')).recipes;
  assert.equal(index.length, readdirSync(new URL('recipes/', dir)).length);
  for (const e of index) {
    const bytes = readFileSync(new URL(e.url, dir));
    assert.deepEqual(validateRecipe(JSON.parse(bytes.toString('utf8'))), [], e.id);
    assert.equal(await sha256Hex(new Uint8Array(bytes)), e.sha256);
    assert.ok(await verifySignature(new Uint8Array(bytes), e.sig, PUBLIC_KEY), `firma ${e.id}`);
    const tampered = new Uint8Array(bytes); tampered[10] ^= 1;
    assert.ok(!(await verifySignature(tampered, e.sig, PUBLIC_KEY)), 'contenuto alterato deve fallire');
  }
});
test('validateRecipe rifiuta azioni non ammesse e schema futuro', () => {
  const base = JSON.parse(readFileSync(new URL('../recipes/comma1bis.json', import.meta.url), 'utf8'));
  assert.ok(validateRecipe({ ...base, schema: 99 }).some((x) => /schema/.test(x)));
  assert.ok(validateRecipe({ ...base, steps: [{ do: 'eval', field: 'cf' }] }).some((x) => /non ammessa/.test(x)));
  assert.ok(validateRecipe({ ...base, steps: [{ do: 'type', field: 'inesistente' }] }).some((x) => /non definito/.test(x)));
  assert.ok(validateRecipe({ ...base, outcomes: [{ name: 'x', bodyContains: 'a', then: ['rm -rf'] }] }).some((x) => /non ammessa/.test(x)));
});
test('validateRecipe accetta recheck; le ricette confermano da sole la pagina «conferma dati»', () => {
  const base = JSON.parse(readFileSync(new URL('../recipes/comma1bis.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateRecipe({ ...base, outcomes: [{ name: 'x', bodyContains: 'a', then: ['recheck'] }] }), []);
  for (const id of ['comma1', 'comma1bis', 'comma1ter']) {
    for (const where of ['../recipes/', '../extension/recipes/']) {
      const r = JSON.parse(readFileSync(new URL(`${where}${id}.json`, import.meta.url), 'utf8'));
      assert.deepEqual(validateRecipe(r), [], `${where}${id}`);
      const o = r.outcomes.find((x) => x.name === 'conferma_dati');
      assert.deepEqual(o.then, ['click:confermaDati', 'recheck'], `${where}${id}`);
      assert.ok(r.healthSkip.includes('confermaDati'), `${where}${id}: healthSkip`);
      assert.equal(r.minExtension, '1.4.0', `${where}${id}: minExtension`);
    }
  }
});
