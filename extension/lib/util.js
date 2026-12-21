// Funzioni pure condivise tra service worker, side panel e test Node.

export const ENGINE_SCHEMA = 1;

const STEP_ACTIONS = ['type', 'select', 'check', 'click', 'wait'];
const THEN_RE = /^(next|pause|recheck|click:[A-Za-z0-9_]+)$/;

/** CSV senza intestazione. Separatore rilevato dalla prima riga (',' oppure ';'). */
export function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = ''; rows.push(row); row = [];
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/** Colonne 1-based (come !COLn di UI.Vision) -> valori nominati + `importo` composto. */
export function buildValues(row, columns, riga) {
  const v = { riga: String(riga) };
  for (const [name, col] of Object.entries(columns || {})) {
    v[name] = String((row && row[col - 1]) ?? '').trim();
  }
  if (v.importoInt !== undefined) {
    v.importo = v.importoDec ? `${v.importoInt},${v.importoDec}` : v.importoInt;
  }
  return v;
}

export function fillTemplate(str, values) {
  return String(str ?? '').replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) => values[k] ?? '');
}

export function compareVersions(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

/** Pattern tipo match-pattern di Chrome: schema://host/percorso con '*'. La porta è ignorata. */
export function matchSite(url, patterns) {
  let u;
  try { u = new URL(url); } catch { return false; }
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return (patterns || []).some((p) => {
    const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(p);
    if (!m) return false;
    if (m[1] !== '*' && `${m[1]}:` !== u.protocol) return false;
    const host = m[2].startsWith('*.')
      ? `^(?:.*\\.)?${esc(m[2].slice(2)).replace(/\*/g, '.*')}$`
      : `^${esc(m[2]).replace(/\*/g, '.*')}$`;
    if (!new RegExp(host).test(u.hostname)) return false;
    return new RegExp(`^${esc(m[3]).replace(/\*/g, '.*')}$`).test(u.pathname + u.search);
  });
}

/** Ritorna la lista di errori (vuota = ricetta valida). */
export function validateRecipe(r) {
  const e = [];
  if (!r || typeof r !== 'object') return ['la ricetta non è un oggetto'];
  if (!r.id || typeof r.id !== 'string') e.push('id mancante');
  if (!r.version || typeof r.version !== 'string') e.push('version mancante');
  if (typeof r.schema !== 'number') e.push('schema mancante');
  else if (r.schema > ENGINE_SCHEMA) e.push(`schema ${r.schema} non supportato (motore: ${ENGINE_SCHEMA}): aggiorna l'estensione`);
  if (!Array.isArray(r.sites) || !r.sites.length || r.sites.some((s) => typeof s !== 'string')) e.push('sites non valido');
  if (!r.columns || typeof r.columns !== 'object') e.push('columns mancante');
  const fields = r.fields;
  if (!fields || typeof fields !== 'object') e.push('fields mancante');
  else {
    for (const [k, v] of Object.entries(fields)) {
      const l = Array.isArray(v) ? v : [v];
      if (!l.length || l.some((s) => typeof s !== 'string' || !s)) e.push(`fields.${k}: selettori non validi`);
    }
  }
  const has = (f) => fields && Object.prototype.hasOwnProperty.call(fields, f);
  if (!r.guard || !r.guard.present) e.push('guard.present mancante');
  if (!Array.isArray(r.steps) || !r.steps.length) e.push('steps mancante');
  else {
    r.steps.forEach((s, i) => {
      if (!STEP_ACTIONS.includes(s.do)) e.push(`steps[${i}]: azione '${s.do}' non ammessa`);
      else if (s.do !== 'wait' && !has(s.field)) e.push(`steps[${i}]: campo '${s.field}' non definito`);
    });
  }
  if (!Array.isArray(r.outcomes) || !r.outcomes.length) e.push('outcomes mancante');
  else {
    r.outcomes.forEach((o, i) => {
      if (!o.name) e.push(`outcomes[${i}]: name mancante`);
      if (!Array.isArray(o.then)) e.push(`outcomes[${i}]: then mancante`);
      else {
        for (const a of o.then) {
          if (!THEN_RE.test(a)) e.push(`outcomes[${i}]: azione '${a}' non ammessa`);
          else if (a.startsWith('click:') && !has(a.slice(6))) e.push(`outcomes[${i}]: campo '${a.slice(6)}' non definito`);
        }
      }
      if (!['present', 'absent', 'bodyContains', 'textIn'].some((k) => o[k])) e.push(`outcomes[${i}]: nessuna condizione`);
    });
  }
  return e;
}

export async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Firma ECDSA P-256/SHA-256, formato IEEE-P1363 (r||s), base64. */
export async function verifySignature(bytes, sigB64, jwk) {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64ToBytes(sigB64), bytes);
}
