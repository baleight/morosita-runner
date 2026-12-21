// Motore COGE → flusso "Verifica Massiva Inadempienza 48-bis" (IRMEQS) e righe per il runner.
// Funzioni pure (niente chrome.*, niente DOM): condivise tra side panel e test Node.
// Porta di tracciato.py (convertitore Python) + esclusione righe, contatore scelto, file degli scartati.
//
// Regole (Manuale Verifiche di Inadempienza v10.0.0, Agenzia delle Entrate-Riscossione):
//  - ogni record è lungo esattamente 300 caratteri, ASCII;
//  - record separati da CRLF, SENZA newline dopo l'ultimo;
//  - tre tipi di record: RMA (testa), RMD (dettaglio richiesta), RMZ (coda);
//  - numerici: allineati a destra con '0' a sinistra; filler/indirizzo: spazi;
//  - nome file = campo "Identificativo file" del record RMA (pos. 11-30) + ".txt"
//    → IRMEQS + anno (4 cifre) + progressivo (10 cifre), es. IRMEQS20260000000009.txt

export const LUNGHEZZA_RECORD = 300;
export const CONTATORE_MAX = 9999999999;

/** Valore del campo H "Tipologia pagamento" (pos. 65). `recipe` = ricetta dell'estensione che compila quel form. */
export const TIPOLOGIE = {
  2: { codice: '2', comma: '1-ter', recipe: 'comma1ter', etichetta: 'comma 1-ter (importi fino a 5.000 €)' },
  1: { codice: '1', comma: '1-bis', recipe: 'comma1bis', etichetta: 'comma 1-bis (importi oltre 2.500 €)' },
  ' ': { codice: ' ', comma: '1', recipe: 'comma1', etichetta: 'comma 1 (importi oltre 5.000 €)' },
};

export const TIPI_PAGAMENTO = ['STIPENDIO', 'FATTURA'];

/* ------------------------------------------------------------------ utilità */

const pad = (rec) => (rec + ' '.repeat(LUNGHEZZA_RECORD)).slice(0, LUNGHEZZA_RECORD);
const progr = (n) => String(n).padStart(7, '0').slice(-7);
const soloCifre = (s) => String(s).replace(/\D/g, '');

/** Decodifica byte→stringa 1:1 (latin-1), così un byte = un carattere e le posizioni restano esatte. */
export function decodeLatin1(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return s;
}

function toAscii(testo) {
  const bytes = new Uint8Array(testo.length);
  let sostituiti = false;
  for (let i = 0; i < testo.length; i++) {
    const c = testo.charCodeAt(i);
    if (c < 128) bytes[i] = c; else { bytes[i] = 63; sostituiti = true; } // '?'
  }
  return { bytes, sostituiti };
}

/** 258799 centesimi → "2.587,99". */
export function formatEuro(cent) {
  const intero = String(Math.floor(cent / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${intero},${String(cent % 100).padStart(2, '0')}`;
}

/** Divide il contenuto in record (senza terminatori). Accetta Uint8Array o stringa; CRLF e LF; scarta il newline finale. */
export function leggiRecord(data) {
  const testo = typeof data === 'string' ? data : decodeLatin1(data);
  const righe = testo.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  while (righe.length && righe[righe.length - 1] === '') righe.pop();
  return righe;
}

/** "0000000020" / 20 / "20" → 20; non valido (0, >10 cifre, non intero, testo) → null. */
export function parseContatore(v) {
  const s = String(v ?? '').trim();
  if (!/^\d{1,10}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= CONTATORE_MAX ? n : null;
}

export function nomeIrmeqs(anno, contatore) {
  return `IRMEQS${anno}${String(contatore).padStart(10, '0')}.txt`;
}

/* ---------------------------------------------------------------- validazione */

const ODD = {
  0: 1, 1: 0, 2: 5, 3: 7, 4: 9, 5: 13, 6: 15, 7: 17, 8: 19, 9: 21, A: 1, B: 0, C: 5, D: 7, E: 9, F: 13, G: 15,
  H: 17, I: 19, J: 21, K: 2, L: 4, M: 18, N: 20, O: 11, P: 3, Q: 6, R: 8, S: 12, T: 14, U: 16, V: 10, W: 22,
  X: 25, Y: 24, Z: 23,
};
const valEven = (c) => (/\d/.test(c) ? Number(c) : c.charCodeAt(0) - 65);

/** Controllo formale (16 caratteri) + carattere di controllo, per persona fisica. */
export function codiceFiscaleValido(cf) {
  cf = String(cf).trim().toUpperCase();
  if (cf.length !== 16 || !/^[0-9A-Z]+$/.test(cf)) return false;
  let somma = 0;
  for (let i = 0; i < 15; i++) somma += i % 2 === 0 ? ODD[cf[i]] : valEven(cf[i]);
  return String.fromCharCode(65 + (somma % 26)) === cf[15];
}

/** Messaggio se l'importo (in centesimi) viola la soglia della tipologia, altrimenti null. */
export function sogliaImporto(cent, tipologia) {
  const e = formatEuro(cent);
  if (tipologia === '2' && cent > 500000) return `importo ${e} € oltre 5.000 € (fuori soglia comma 1-ter)`;
  if (tipologia === '1' && cent <= 250000) return `importo ${e} € non superiore a 2.500 € (comma 1-bis)`;
  if (tipologia === ' ' && cent <= 500000) return `importo ${e} € non superiore a 5.000 € (comma 1)`;
  return null;
}

/* -------------------------------------------------------------------- lettura */

/**
 * Capisce dal contenuto (e, per l'xlsx, anche dal nome) che tipo di file è stato scelto.
 * Ritorna 'xlsx' (elenco fornitori) | 'xls' (Excel vecchio, non supportato) | 'coge' (File_Massivo / IRMEQS)
 * | 'csv' (righe già pronte per il runner) | 'vuoto'.
 */
export function riconosciFormato(bytes, nomeFile = '') {
  if (!bytes || !bytes.length) return 'vuoto';
  const firma = (...b) => b.every((x, i) => bytes[i] === x);
  if (firma(0x50, 0x4b, 0x03, 0x04) || /\.xlsx$/i.test(nomeFile)) return 'xlsx';
  if (firma(0xd0, 0xcf, 0x11, 0xe0)) return 'xls';
  const primo = leggiRecord(decodeLatin1(bytes.subarray(0, 2048))).find((r) => r.trim() !== '');
  if (primo === undefined) return 'vuoto';
  return /^RM[ADZ]\d{7}/.test(primo) ? 'coge' : 'csv';
}

/**
 * Legge un file COGE (File_Massivo…txt).
 * Ritorna { ok, errori, avvisi, testata, righe }. `righe` sono i record RMD con i campi già estratti;
 * `errori` sono bloccanti (non si genera nulla), `avvisi` no.
 */
export function leggiCoge(data) {
  const recs = leggiRecord(data);
  const errori = [];
  const avvisi = [];
  if (!recs.length) return { ok: false, errori: ['Il file è vuoto o illeggibile.'], avvisi, testata: null, righe: [] };

  if (!recs[0].startsWith('RMA')) errori.push('Il primo record non è di tipo RMA (testa).');
  if (!recs[recs.length - 1].startsWith('RMZ')) errori.push("L'ultimo record non è di tipo RMZ (coda).");

  const rma = pad(recs[0]);
  const ident = rma.slice(10, 30);
  const testata = {
    ident,
    anno: ident.slice(6, 10),
    contatore: parseContatore(ident.slice(10, 20)),
    dataCreazione: rma.slice(30, 38),
    versione: rma.slice(38, 41),
  };
  if (!/^IRMEQS\d{14}$/.test(ident)) avvisi.push(`Identificativo file inatteso nella testa: '${ident.trim()}'.`);
  else if (testata.dataCreazione.slice(0, 4) !== testata.anno) {
    avvisi.push(`L'anno dell'identificativo (${testata.anno}) è diverso da quello della data di creazione (${testata.dataCreazione.slice(0, 4)}).`);
  }

  const righe = [];
  recs.forEach((rec, i) => {
    const n = i + 1;
    if (rec.length !== LUNGHEZZA_RECORD) errori.push(`Record n. ${n}: lunghezza ${rec.length} invece di 300 caratteri.`);
    const tipo = rec.slice(0, 3);
    if (tipo === 'RMD') {
      const r = pad(rec);
      const cifre = soloCifre(r.slice(49, 64));
      righe.push({
        n,
        tipoSogg: r[17],
        cfRaw: r.slice(18, 34),
        cf: r.slice(18, 34).trim().toUpperCase(),
        idRaw: r.slice(34, 49),
        idPagamento: r.slice(34, 49).trim(),
        cifre,
        importoCent: cifre ? Number(cifre) : 0,
        rmd: r,
      });
    } else if (tipo !== 'RMA' && tipo !== 'RMZ') {
      errori.push(`Record n. ${n}: tipo record sconosciuto '${tipo}'.`);
    }
  });
  if (!righe.length) errori.push('Nessun record RMD (dettaglio) trovato nel file.');
  return { ok: errori.length === 0, errori, avvisi, testata, righe };
}

/**
 * Controlli per riga rispetto alla tipologia scelta. Ritorna un array parallelo a `righe`:
 * per ciascuna, la lista di problemi `{ codice, msg }` (vuota = riga a posto).
 * Codici: tipo_soggetto | cf | importo_zero | soglia | tipologia_pf
 */
export function controllaRighe(righe, tipologia) {
  return righe.map((r) => {
    const p = [];
    if (r.tipoSogg !== '1' && r.tipoSogg !== '2') {
      p.push({ codice: 'tipo_soggetto', msg: `tipo soggetto '${r.tipoSogg.trim() || 'vuoto'}' non valido (1 = persona fisica, 2 = persona giuridica)` });
    } else if (r.tipoSogg === '1' && !codiceFiscaleValido(r.cf)) {
      p.push({ codice: 'cf', msg: 'codice fiscale non valido' });
    } else if (r.tipoSogg === '2' && !/^\d{11}$/.test(r.cf)) {
      p.push({ codice: 'cf', msg: 'partita IVA / codice fiscale di persona giuridica non valido (servono 11 cifre)' });
    }
    if (tipologia === '1' && (r.tipoSogg !== '1' || r.cf.length !== 16)) {
      p.push({ codice: 'tipologia_pf', msg: 'il comma 1-bis richiede persona fisica con codice fiscale di 16 caratteri' });
    }
    if (r.note) p.push({ codice: 'nota', msg: r.note }); // righe da import xlsx (es. CF diverso da P.IVA)
    if (!r.importoCent) p.push({ codice: 'importo_zero', msg: 'importo assente o pari a zero' });
    else {
      const m = sogliaImporto(r.importoCent, tipologia);
      if (m) p.push({ codice: 'soglia', msg: m });
    }
    return p;
  });
}

/* ----------------------------------------------------------------- generazione */

function rmz(prog, ident, data, totale) {
  return pad(`RMZ${progr(prog)}${ident}${data}${progr(totale)}`);
}

/**
 * File IRMEQS conforme per il portale, a partire dalle sole righe selezionate.
 * `opzioni`: { tipologia: '2'|'1'|' ', contatore: 1..9999999999 } (contatore = ultime 10 cifre dell'identificativo).
 * Ritorna { ok, errori, avvisi, nomeFile, testo, contenuto (Uint8Array), righe, contatore }.
 */
export function generaIrmeqs(righe, testata, opzioni) {
  const errori = [];
  const avvisi = [];
  const { tipologia } = opzioni;
  const contatore = parseContatore(opzioni.contatore);
  if (!TIPOLOGIE[tipologia]) errori.push(`Tipologia pagamento '${tipologia}' non valida (ammessi: 1, 2, spazio).`);
  if (contatore === null) errori.push(`Contatore non valido: serve un numero intero da 1 a ${CONTATORE_MAX}.`);
  if (!righe.length) errori.push("Nessuna riga selezionata: non c'è nulla da convertire.");
  if (errori.length) return { ok: false, errori, avvisi, nomeFile: '', testo: '', contenuto: new Uint8Array(0), righe: [] };

  const ident = `IRMEQS${testata.anno}${String(contatore).padStart(10, '0')}`;
  const out = [pad(`RMA${progr(1)}${ident}${testata.dataCreazione}${testata.versione}`)];
  righe.forEach((r, i) => {
    const importo = r.cifre.padStart(15, '0').slice(-15);
    // A tipo, B progressivo record, C progr. richiesta (invariato), D tipo soggetto, E CF, F id pagamento, G importo, H tipologia.
    out.push(pad(`RMD${progr(i + 2)}${r.rmd.slice(10, 17)}${r.tipoSogg}${r.cfRaw.toUpperCase()}${r.idRaw}${importo}${tipologia}`));
  });
  out.push(rmz(righe.length + 2, ident, testata.dataCreazione, righe.length + 2));

  const testo = out.join('\r\n');
  const { bytes, sostituiti } = toAscii(testo);
  if (sostituiti) avvisi.push("Alcuni caratteri non-ASCII sono stati sostituiti con '?'.");
  return { ok: true, errori, avvisi, nomeFile: `${ident}.txt`, testo, contenuto: bytes, righe: out, contatore };
}

/**
 * File COGE valido (RMA+RMD+RMZ) con le sole righe escluse, da reimportare in seguito
 * (ad esempio con un'altra tipologia). I record RMD restano quelli originali; cambiano solo i progressivi.
 * Ritorna null se non c'è nessuna riga.
 */
export function generaScartati(righe, testata) {
  if (!righe.length) return null;
  const out = [pad(`RMA${progr(1)}${testata.ident}${testata.dataCreazione}${testata.versione}`)];
  righe.forEach((r, i) => out.push(`RMD${progr(i + 2)}${r.rmd.slice(10)}`));
  out.push(rmz(righe.length + 2, testata.ident, testata.dataCreazione, righe.length + 2));
  const { bytes } = toAscii(out.join('\r\n'));
  const suffisso = testata.ident.slice(10) || 'file';
  return { nomeFile: `File_Massivo_scartati_${suffisso}.txt`, contenuto: bytes, righe: out };
}

/**
 * Righe nella struttura del runner: `0,F,CF,STIPENDIO,2587,99` (n. riga da 0, F/G, CF, tipo pagamento, euro, centesimi).
 * Ritorna { righe: string[][], csv: string }.
 */
export function generaRigheRunner(righe, tipoPagamento) {
  const etichetta = String(tipoPagamento || '').replace(/[,;\r\n]/g, ' ').trim();
  const out = righe.map((r, i) => [
    String(i),
    r.tipoSogg === '2' ? 'G' : 'F',
    r.cf,
    etichetta,
    String(Math.floor(r.importoCent / 100)),
    String(r.importoCent % 100).padStart(2, '0'),
  ]);
  return { righe: out, csv: out.map((x) => x.join(',')).join('\n') };
}
