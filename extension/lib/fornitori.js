// Import di un export "Fornitori" (.xlsx) con la stessa forma dei dati prodotti da leggiCoge (lib/coge.js),
// così selezione righe, controlli, righe del runner e file IRMEQS si riusano senza modifiche.
// Funzioni pure (niente DOM, niente chrome.*).
//
// Colonne riconosciute per NOME dell'intestazione (l'ordine non conta):
//   obbligatorie: "N. Documento", "Codice Fiscale", "Totale importi dettaglio"
//   facoltative : "Partita IVA", "Business Partner", "Attivo", "Anno"

import { LUNGHEZZA_RECORD } from './coge.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const progr = (n) => String(n).padStart(7, '0').slice(-7);
const pad = (rec) => (rec + ' '.repeat(LUNGHEZZA_RECORD)).slice(0, LUNGHEZZA_RECORD);

const COL = {
  doc: 'ndocumento',
  cf: 'codicefiscale',
  piva: 'partitaiva',
  importo: 'totaleimportidettaglio',
  partner: 'businesspartner',
  attivo: 'attivo',
  anno: 'anno',
};

/** "416367.62" / "1.234,5" / "9950.0" → centesimi (intero) oppure null se non numerico. */
export function importoInCentesimi(testo) {
  let s = String(testo ?? '').trim().replace(/\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); // formato italiano
  const m = /^(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length <= 2) return Number(m[1]) * 100 + Number(frac.padEnd(2, '0'));
  return Math.round(Number(s) * 100);
}

/** Testata del flusso (l'xlsx non la contiene): anno, data creazione AAAAMMGG, contatore e versione scelti dall'utente. */
export function creaTestata({ anno, contatore = null, dataCreazione, versione = 'R01' }) {
  const ident = `IRMEQS${anno}${String(contatore ?? 0).padStart(10, '0')}`;
  return { ident, anno: String(anno), contatore, dataCreazione, versione };
}

export function oggiAAAAMMGG(d = new Date()) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Converte la matrice del foglio (intestazione in prima riga) in { ok, errori, avvisi, testata, righe, tipologiaSuggerita }.
 * `righe` ha gli stessi campi dei record RMD di leggiCoge, più `note` (stringa, vuota se la riga è a posto)
 * e `fornitore` (Business Partner, solo per i messaggi).
 */
export function leggiFornitori(matrice, { oggi = oggiAAAAMMGG() } = {}) {
  const errori = [];
  const avvisi = [];
  if (!matrice.length) return { ok: false, errori: ['Il file è vuoto o illeggibile.'], avvisi, testata: null, righe: [] };

  const intest = matrice[0].map(norm);
  const idx = Object.fromEntries(Object.entries(COL).map(([k, nome]) => [k, intest.indexOf(nome)]));
  const mancanti = [['doc', 'N. Documento'], ['cf', 'Codice Fiscale'], ['importo', 'Totale importi dettaglio']]
    .filter(([k]) => idx[k] < 0).map(([, n]) => n);
  if (mancanti.length) {
    errori.push(`Colonne mancanti nell'intestazione: ${mancanti.join(', ')}.`);
    return { ok: false, errori, avvisi, testata: null, righe: [] };
  }
  const cella = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');

  const righe = [];
  matrice.slice(1).forEach((r, i) => {
    const nRiga = i + 2; // numero di riga nel foglio
    const notes = [];
    const piva = cella(r, 'piva').replace(/\s/g, '').toUpperCase();
    let cf = cella(r, 'cf').replace(/\s/g, '').toUpperCase();
    if (!cf && piva) { cf = piva; notes.push('codice fiscale assente: usata la partita IVA'); }
    else if (cf && piva && cf !== piva) notes.push(`codice fiscale diverso dalla partita IVA (${piva})`);
    if (idx.attivo >= 0 && cella(r, 'attivo') && cella(r, 'attivo').toLowerCase() !== 'si') {
      notes.push(`riga non attiva (Attivo = ${cella(r, 'attivo')})`);
    }

    const centesimi = importoInCentesimi(cella(r, 'importo'));
    if (centesimi === null && cella(r, 'importo')) notes.push(`importo non numerico («${cella(r, 'importo')}»)`);
    const importoCent = centesimi ?? 0;
    const cifre = String(importoCent);

    const doc = cella(r, 'doc').replace(/\D/g, '');
    if (!doc) notes.push('numero documento assente');
    const idRaw = doc.padStart(15, ' ').slice(-15);
    const tipoSogg = cf.length === 16 ? '1' : '2';
    const cfRaw = cf.padEnd(16, ' ').slice(0, 16);

    const n = righe.length + 2; // n. record nel flusso (RMA = 1)
    const rmd = pad(`RMD${progr(n)}${progr(righe.length + 1)}${tipoSogg}${cfRaw}${idRaw}${cifre.padStart(15, '0').slice(-15)}`);
    righe.push({
      n: nRiga, tipoSogg, cfRaw, cf, idRaw, idPagamento: doc, cifre, importoCent, rmd,
      note: notes.join('; '), fornitore: cella(r, 'partner'),
    });
  });
  if (!righe.length) errori.push('Nessuna riga dati sotto l\'intestazione.');

  const annoFile = idx.anno >= 0 ? /^(\d{4})(?:\.0+)?$/.exec(cella(matrice[1] || [], 'anno'))?.[1] : null;
  const testata = creaTestata({ anno: annoFile || oggi.slice(0, 4), dataCreazione: oggi });

  const conNote = righe.filter((x) => x.note).length;
  if (conNote) avvisi.push(`${conNote} righe da controllare (segnate con ⚠).`);

  // Tutti oltre 5.000 € → comma 1 (campo H vuoto); tutti fino a 5.000 € → comma 1-ter; misto → nessun suggerimento.
  const valide = righe.filter((x) => x.importoCent > 0);
  let tipologiaSuggerita = null;
  if (valide.length) {
    if (valide.every((x) => x.importoCent > 500000)) tipologiaSuggerita = ' ';
    else if (valide.every((x) => x.importoCent <= 500000)) tipologiaSuggerita = '2';
  }
  return { ok: errori.length === 0, errori, avvisi, testata, righe, tipologiaSuggerita };
}
