// Lettore minimo di file .xlsx (primo foglio) → matrice di stringhe. Nessuna dipendenza esterna.
// Funzioni condivise tra side panel e test Node: usa solo DecompressionStream (Chrome e Node ≥ 18).
// Supporta celle inlineStr, sharedStrings e numeri; ignora formattazione, formule e fogli successivi.

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

const utf8 = new TextDecoder('utf-8');

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Elenca le entry dello ZIP: Map nome → { metodo, compressi, offset }. */
function leggiDirectory(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Non è un file .xlsx valido (archivio ZIP non riconosciuto).');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== SIG_CEN) throw new Error('Archivio ZIP danneggiato.');
    const metodo = dv.getUint16(p + 10, true);
    const compressi = dv.getUint32(p + 20, true);
    const lenNome = dv.getUint16(p + 28, true);
    const lenExtra = dv.getUint16(p + 30, true);
    const lenCommento = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    const nome = utf8.decode(bytes.subarray(p + 46, p + 46 + lenNome));
    entries.set(nome, { metodo, compressi, offset });
    p += 46 + lenNome + lenExtra + lenCommento;
  }
  return entries;
}

async function leggiEntry(bytes, entries, nome) {
  const e = entries.get(nome);
  if (!e) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(e.offset, true) !== SIG_LOC) throw new Error('Archivio ZIP danneggiato.');
  const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
  const dati = bytes.subarray(start, start + e.compressi);
  if (e.metodo === 0) return utf8.decode(dati);
  if (e.metodo === 8) return utf8.decode(await inflateRaw(dati));
  throw new Error(`Metodo di compressione ZIP non supportato (${e.metodo}).`);
}

const unescapeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');

/** Testo di un blocco <si>/<is>: concatena tutti i <t> (rich text incluso). */
function testoRich(xml) {
  let s = '';
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += unescapeXml(m[1]);
  return s;
}

/** "AB12" → indice colonna 0-based (A=0, B=1, …, AA=26). */
function colonna(rif) {
  let n = 0;
  for (const c of rif.replace(/\d/g, '')) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

/** Percorso del primo foglio, risolto tramite workbook.xml + rels (fallback sheet1.xml). */
async function percorsoPrimoFoglio(bytes, entries) {
  const wb = await leggiEntry(bytes, entries, 'xl/workbook.xml');
  const rels = await leggiEntry(bytes, entries, 'xl/_rels/workbook.xml.rels');
  const rid = wb && /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wb)?.[1];
  if (rid && rels) {
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (new RegExp(`\\bId="${rid}"`).test(m[0])) {
        const t = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
        if (t) return t.startsWith('/') ? t.slice(1) : `xl/${t}`;
      }
    }
  }
  return 'xl/worksheets/sheet1.xml';
}

/**
 * Legge il primo foglio di un .xlsx. Ritorna { righe: string[][] }: numeri come stringa originale del file
 * (es. "416367.62", senza passare da float), celle vuote = ''. Le righe completamente vuote sono scartate.
 */
export async function leggiXlsx(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const entries = leggiDirectory(bytes);

  const sst = await leggiEntry(bytes, entries, 'xl/sharedStrings.xml');
  const condivise = sst ? [...sst.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => testoRich(m[1])) : [];

  const foglio = await leggiEntry(bytes, entries, await percorsoPrimoFoglio(bytes, entries));
  if (foglio == null) throw new Error('Foglio di lavoro non trovato nel file .xlsx.');

  const righe = [];
  for (const rm of foglio.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const riga = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const rif = /\br="([A-Z]+\d+)"/.exec(cm[1])?.[1];
      const tipo = /\bt="([^"]+)"/.exec(cm[1])?.[1];
      const corpo = cm[2] || '';
      let val = '';
      if (tipo === 'inlineStr') val = testoRich(corpo);
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
        if (v != null) val = tipo === 's' ? (condivise[Number(v)] ?? '') : unescapeXml(v);
      }
      riga[rif ? colonna(rif) : riga.length] = val;
    }
    for (let i = 0; i < riga.length; i++) if (riga[i] === undefined) riga[i] = '';
    if (riga.some((x) => x.trim() !== '')) righe.push(riga);
  }
  return { righe };
}
