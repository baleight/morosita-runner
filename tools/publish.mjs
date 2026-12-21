// Uso: node tools/publish.mjs [cartella-ricette]   (default: la radice del repo)
// SOLO MAINTAINER: serve la chiave privata tools/private-key.jwk (mai nel repo, vedi .gitignore).
// 1. legge <cartella>/recipes/*.json  2. calcola sha256 e firma ECDSA  3. scrive <cartella>/index.json
// 4. solo con la cartella di default: copia le ricette "di fabbrica" dentro l'estensione (extension/recipes/) per l'uso offline.
import { readFileSync, writeFileSync, readdirSync, copyFileSync, existsSync } from 'node:fs';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { validateRecipe } from '../extension/lib/util.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const ext = join(root, 'extension');
const custom = process.argv[2];
const repo = resolve(custom || root);

const keyFile = join(here, 'private-key.jwk');
if (!existsSync(keyFile)) {
  console.error('Manca tools/private-key.jwk: solo il maintainer può firmare e pubblicare le ricette.\n'
    + 'Se vuoi un tuo canale di ricette, genera le tue chiavi con tools/keygen.mjs (vedi docs/MANUTENZIONE.md).');
  process.exit(1);
}
const privateKey = createPrivateKey({ key: JSON.parse(readFileSync(keyFile, 'utf8')), format: 'jwk' });
const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));

const entries = [];
for (const file of readdirSync(join(repo, 'recipes')).filter((f) => f.endsWith('.json')).sort()) {
  const bytes = readFileSync(join(repo, 'recipes', file));
  const recipe = JSON.parse(bytes.toString('utf8'));
  const errors = validateRecipe(recipe);
  if (errors.length) { console.error(`${file}: ${errors.join('; ')}`); process.exit(1); }
  const sig = sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' });
  entries.push({
    id: recipe.id,
    version: recipe.version,
    url: `recipes/${file}`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sig: sig.toString('base64'),
    minExtension: recipe.minExtension || '1.0.0',
  });
  if (!custom) copyFileSync(join(repo, 'recipes', file), join(ext, 'recipes', file));
}
writeFileSync(join(repo, 'index.json'), JSON.stringify({ generated: new Date().toISOString(), recipes: entries }, null, 2) + '\n');
if (!custom) writeFileSync(join(ext, 'recipes', 'index.json'), JSON.stringify(entries.map((e) => e.id)) + '\n');
console.log(`Pubblicate ${entries.length} ricette in ${repo}/index.json (estensione v${manifest.version})`);
