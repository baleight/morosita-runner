// Sezione "Importa file" del side panel: un solo selettore per file COGE, elenco fornitori xlsx e CSV del runner.
// Per COGE/xlsx: lettura, controllo righe, esclusione e download; il CSV va direttamente al runner.
// Tutta la logica sui tracciati sta in lib/coge.js; qui solo interfaccia. Nessuna chiamata di rete.
import {
  TIPOLOGIE, controllaRighe, formatEuro, generaIrmeqs, generaRigheRunner, generaScartati, leggiCoge, nomeIrmeqs,
  parseContatore, riconosciFormato,
} from './lib/coge.js';
import { parseCsv } from './lib/util.js';
import { creaTestata, leggiFornitori } from './lib/fornitori.js';
import { leggiXlsx } from './lib/xlsx.js';

const $ = (id) => document.getElementById(id);
const maskCf = (v) => (v.length > 8 ? `${v.slice(0, 4)}…${v.slice(-2)}` : v);
const dataIt = (d) => (/^\d{8}$/.test(d) ? `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}` : d.trim());

let ctx; // { useRows(csv), recipeId(), recipeLabel() }
let st = null; // { nome, testata, righe, problemi, sel:Set<indice> }

/** kind: 'err' | 'ok' | undefined (avviso). */
function msg(testo, kind) {
  const a = $('cogeMsg');
  a.hidden = !testo;
  a.textContent = testo || '';
  a.className = `alert${kind ? ` ${kind}` : ''}`;
}

function scarica(nomeFile, bytes) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([bytes], { type: 'text/plain' })),
    download: nomeFile,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const tipologia = () => $('cogeTipologia').value;
const indici = (fn) => st.righe.map((_, i) => i).filter(fn);
const selezionate = () => indici((i) => st.sel.has(i)).map((i) => st.righe[i]);
const escluse = () => indici((i) => !st.sel.has(i)).map((i) => st.righe[i]);

/* ------------------------------------------------------------------- render */

function ricalcolaControlli() {
  st.problemi = controllaRighe(st.righe, tipologia());
}

function renderLista() {
  const frag = document.createDocumentFragment();
  st.righe.forEach((r, i) => {
    const p = st.problemi[i];
    const riga = document.createElement('label');
    riga.className = `cr${p.length ? ' bad' : ''}${st.sel.has(i) ? '' : ' off'}`;
    const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: st.sel.has(i) });
    cb.dataset.i = String(i);
    const n = Object.assign(document.createElement('span'), { className: 'n', textContent: String(i + 1) });
    const cf = Object.assign(document.createElement('span'), {
      className: 'cf', textContent: maskCf(r.cf), title: r.fornitore ? `${r.cf} · ${r.fornitore}` : r.cf,
    });
    const imp = Object.assign(document.createElement('span'), { className: 'imp', textContent: `${formatEuro(r.importoCent)} €` });
    riga.append(cb, n, cf, imp);
    if (p.length) {
      const motivo = p.map((x) => x.msg).join('; ');
      riga.appendChild(Object.assign(document.createElement('span'), { className: 'st', textContent: `⚠ ${motivo}`, title: motivo }));
    }
    frag.appendChild(riga);
  });
  $('cogeList').replaceChildren(frag);
}

function aggiornaRiepilogo() {
  const tot = st.righe.length;
  const sel = st.sel.size;
  const conProblemi = st.problemi.filter((p) => p.length).length;
  const problemiTenuti = [...st.sel].filter((i) => st.problemi[i].length).length;
  const cent = [...st.sel].reduce((a, i) => a + st.righe[i].importoCent, 0);
  $('cogeSummary').textContent = `${sel} di ${tot} righe selezionate · ${conProblemi} con problemi`
    + `${problemiTenuti ? ` (${problemiTenuti} ancora selezionate)` : ''} · totale selezionato ${formatEuro(cent)} €`;
  $('btnCogeScartati').textContent = `Righe escluse (${tot - sel})`;
  $('btnCogeIrmeqs').textContent = `Scarica IRMEQS (${sel})`;
  $('btnCogeRunner').textContent = `Usa nel runner (${sel})`;
  const contatoreOk = parseContatore($('cogeContatore').value) !== null;
  $('btnCogeRunner').disabled = sel === 0;
  $('btnCogeIrmeqs').disabled = sel === 0 || !contatoreOk;
  $('btnCogeScartati').disabled = tot - sel === 0;
}

function aggiornaNome() {
  if (st && !$('cogeXlsxFields').hidden) aggiornaTestataXlsx();
  const c = parseContatore($('cogeContatore').value);
  const el = $('cogeNome');
  if (c === null) {
    el.textContent = 'Contatore non valido: serve un numero intero da 1 a 9.999.999.999.';
    el.className = 'muted bad';
  } else {
    el.textContent = `Nome del file: ${nomeIrmeqs(st.testata.anno, c)}`;
    el.className = 'muted';
  }
  if (st) aggiornaRiepilogo();
}

/* ------------------------------------------------------------------- azioni */

const dataInput = (aaaammgg) => `${aaaammgg.slice(0, 4)}-${aaaammgg.slice(4, 6)}-${aaaammgg.slice(6, 8)}`;

/** Per l'xlsx la testata nasce dai campi Anno / Data / Contatore del pannello. */
function aggiornaTestataXlsx() {
  const anno = String($('cogeAnno').value).trim();
  const data = $('cogeData').value.replace(/-/g, '');
  st.testata = creaTestata({
    anno: /^\d{4}$/.test(anno) ? anno : st.testata.anno,
    contatore: parseContatore($('cogeContatore').value),
    dataCreazione: /^\d{8}$/.test(data) ? data : st.testata.dataCreazione,
  });
}

/** File non importabile: niente blocco controlli, niente righe pronte, errore in rosso. */
function scarta(testo) {
  st = null;
  $('cogeWork').hidden = true;
  $('cogeInfo').textContent = '';
  ctx.useRows('');
  msg(testo, 'err');
}

/** Unico punto d'ingresso: il formato si capisce dal contenuto (lib/coge.js → riconosciFormato). */
async function carica(file) {
  msg('');
  $('cogeResult').textContent = '';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const formato = riconosciFormato(bytes, file.name);
  if (formato === 'vuoto' || formato === 'xls') {
    scarta(formato === 'xls'
      ? 'File non utilizzabile: è un Excel nel vecchio formato .xls. Aprilo in Excel e salvalo come .xlsx, poi riprova.'
      : 'File non utilizzabile: è vuoto.');
    return;
  }
  if (formato === 'csv') {
    // Righe già nel formato del runner: nessun controllo COGE, vanno subito ad «Avvia».
    st = null;
    $('cogeWork').hidden = true;
    const testo = new TextDecoder('utf-8').decode(bytes);
    const righe = parseCsv(testo);
    ctx.useRows(testo);
    $('cogeInfo').textContent = `${file.name} · riconosciuto come CSV · ${righe.length} righe pronte per Avvia`;
    const strane = righe.filter((r) => r.length < 6 || !/^[FG]$/i.test((r[1] || '').trim())).length;
    if (strane) {
      msg(`${strane} righe su ${righe.length} non hanno la forma attesa (6 colonne, la seconda F o G: es. 0,F,CODICEFISCALE,STIPENDIO,2587,99).\n`
        + 'Il file non sembra né un file COGE né un CSV per il runner: controlla di aver scelto quello giusto.');
    }
    return;
  }
  ctx.useRows(''); // le righe di un file precedente non devono restare pronte per «Avvia»
  const xlsx = formato === 'xlsx';
  $('cogeXlsxFields').hidden = !xlsx;
  let l;
  if (xlsx) {
    try {
      l = leggiFornitori((await leggiXlsx(bytes)).righe);
    } catch (e) {
      l = { ok: false, errori: [e.message], avvisi: [], testata: null, righe: [] };
    }
  } else l = leggiCoge(bytes);
  if (!l.ok) {
    scarta(`File non utilizzabile (riconosciuto come ${xlsx ? 'elenco fornitori xlsx' : 'file COGE'}):\n• ${l.errori.slice(0, 3).join('\n• ')}${l.errori.length > 3 ? `\n• …e altri ${l.errori.length - 3} errori` : ''}`);
    return;
  }
  st = { nome: file.name, testata: l.testata, righe: l.righe, problemi: [], sel: new Set(l.righe.map((_, i) => i)) };
  if (xlsx) {
    // Suggerimenti dai dati: tipologia dagli importi, pagamento FATTURA; anno/data/contatore a cura dell'utente.
    if (l.tipologiaSuggerita !== null) $('cogeTipologia').value = l.tipologiaSuggerita;
    $('cogePagamento').value = 'FATTURA';
    $('cogeAnno').value = l.testata.anno;
    $('cogeData').value = dataInput(l.testata.dataCreazione);
    $('cogeContatore').value = '';
    $('cogeInfo').textContent = `${file.name} · riconosciuto come elenco fornitori (xlsx) · ${l.righe.length} righe`;
  } else {
    $('cogeInfo').textContent = `${file.name} · riconosciuto come file COGE · ${l.righe.length} righe · flusso ${l.testata.ident} del ${dataIt(l.testata.dataCreazione)}`;
    $('cogeContatore').value = l.testata.contatore ?? '';
  }
  ricalcolaControlli();
  $('cogeWork').hidden = false;
  renderLista();
  aggiornaNome();
  const conProblemi = st.problemi.filter((p) => p.length).length;
  if (l.avvisi.length) msg(l.avvisi.join('\n'));
  else if (conProblemi) msg(`${conProblemi} righe non superano i controlli (segnate con ⚠). Puoi escluderle con «Escludi le righe con problemi».`);
}

function impostaSelezione(fn) {
  st.sel = new Set(indici(fn));
  renderLista();
  aggiornaRiepilogo();
}

function usaNelRunner() {
  const righe = selezionate();
  const { csv } = generaRigheRunner(righe, $('cogePagamento').value);
  ctx.useRows(csv);
  let testo = `${righe.length} righe pronte per «Avvia» (le vedi qui sotto).`;
  const attesa = TIPOLOGIE[tipologia()].recipe;
  if (ctx.recipeId() !== attesa) {
    testo += `\nAttenzione: hai scelto il comma ${TIPOLOGIE[tipologia()].comma} ma la ricetta selezionata è «${ctx.recipeLabel()}». Cambiala nel passo 1 prima di avviare.`;
  } else testo += ' Ora: Verifica pagina → Avvia.';
  $('cogeResult').textContent = testo;
  msg('');
}

function scaricaIrmeqs() {
  const righe = selezionate();
  const r = generaIrmeqs(righe, st.testata, { tipologia: tipologia(), contatore: $('cogeContatore').value });
  if (!r.ok) { msg(r.errori.join('\n'), 'err'); return; }
  scarica(r.nomeFile, r.contenuto);
  const tenuteConProblemi = [...st.sel].filter((i) => st.problemi[i].length).length;
  let testo = `Creato ${r.nomeFile} (${righe.length} righe, ${r.contenuto.length} byte). Caricalo sul portale AdER con «Invio Flussi».`;
  if (tipologia() === '2') testo += '\nPer il comma 1-ter ricordati di spuntare «Accetto» in fase di invio.';
  if (tenuteConProblemi) testo += `\nAttenzione: nel file ci sono ${tenuteConProblemi} righe con ⚠ che hai scelto di tenere.`;
  if (r.avvisi.length) testo += `\n${r.avvisi.join('\n')}`;
  msg(testo, tenuteConProblemi || r.avvisi.length ? undefined : 'ok');
  $('cogeResult').textContent = '';
}

function scaricaScartati() {
  const s = generaScartati(escluse(), st.testata);
  if (!s) return;
  scarica(s.nomeFile, s.contenuto);
  msg(`Creato ${s.nomeFile} con ${s.righe.length - 2} righe escluse. Per rielaborarle in seguito ricaricalo in questa sezione.`, 'ok');
  $('cogeResult').textContent = '';
}

/* --------------------------------------------------------------------- avvio */

export function initCoge(contesto) {
  ctx = contesto;
  $('cogeTipologia').innerHTML = '';
  // Ordine esplicito: le chiavi numeriche di un oggetto vengono riordinate da JS, e il comma 1-ter deve essere il predefinito.
  for (const k of ['2', '1', ' ']) {
    const t = TIPOLOGIE[k];
    $('cogeTipologia').add(new Option(`${t.codice.trim() || '(vuoto)'} – ${t.etichetta}`, t.codice));
  }
  $('cogeTipologia').value = '2';
  $('importFile').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) await carica(f); });
  $('cogeTipologia').addEventListener('change', () => {
    if (!st) return;
    ricalcolaControlli();
    renderLista();
    aggiornaRiepilogo();
  });
  $('cogeContatore').addEventListener('input', () => { if (st) aggiornaNome(); });
  $('cogeAnno').addEventListener('input', () => { if (st) aggiornaNome(); });
  $('cogeData').addEventListener('input', () => { if (st) aggiornaNome(); });
  $('cogeList').addEventListener('change', (e) => {
    const i = Number(e.target.dataset.i);
    if (!st || Number.isNaN(i)) return;
    if (e.target.checked) st.sel.add(i); else st.sel.delete(i);
    e.target.closest('label').classList.toggle('off', !e.target.checked);
    aggiornaRiepilogo();
  });
  $('btnCogeTutte').addEventListener('click', () => st && impostaSelezione(() => true));
  $('btnCogeNessuna').addEventListener('click', () => st && impostaSelezione(() => false));
  $('btnCogeEscludi').addEventListener('click', () => st && impostaSelezione((i) => st.problemi[i].length === 0));
  $('btnCogeRunner').addEventListener('click', () => st && usaNelRunner());
  $('btnCogeIrmeqs').addEventListener('click', () => st && scaricaIrmeqs());
  $('btnCogeScartati').addEventListener('click', () => st && scaricaScartati());
}
