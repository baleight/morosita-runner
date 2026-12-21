// Genera la coppia di chiavi ECDSA P-256 per firmare le ricette.
// La chiave PRIVATA (tools/private-key.jwk) resta sul tuo PC: non caricarla mai su GitHub.
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const priv = join(here, 'private-key.jwk');
if (existsSync(priv) && !process.argv.includes('--force')) {
  console.error('private-key.jwk esiste già. Usa --force solo se vuoi invalidare tutte le ricette firmate.');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
writeFileSync(priv, JSON.stringify(privateKey.export({ format: 'jwk' }), null, 2), { mode: 0o600 });
const pub = publicKey.export({ format: 'jwk' });
writeFileSync(join(here, '..', 'extension', 'lib', 'pubkey.js'),
  `// Chiave pubblica per verificare la firma delle ricette (generata da tools/keygen.mjs).\nexport const PUBLIC_KEY = ${JSON.stringify(pub)};\n`);
console.log('Chiavi generate. Pubblica: extension/lib/pubkey.js  Privata: tools/private-key.jwk (segreta)');
