import { DEFAULT_INDEX_URL } from './lib/config.js';
import { HELP } from './lib/help.js';
import { matchSite, parseCsv } from './lib/util.js';
import { initCoge } from './coge-panel.js';

const $ = (id) => document.getElementById(id);
const send = (type, data = {}) => chrome.runtime.sendMessage({ type, ...data });
const fmtTime = (t) => new Date(t).toLocaleTimeString('it-IT');
const maskCf = (v) => (v.length > 8 ? `${v.slice(0, 4)}…${v.slice(-2)}` : v);

let recipes = {};
let rows = [];
let state = { status: 'idle', log: [], results: [], stats: {} };

/* ------------------------------------------------------------------ ricette */

async function loadRecipes(keep) {
  recipes = await send('getRecipes');
  const sel = $('recipe');
  const chosen = keep || sel.value || (await chrome.storage.local.get('lastRecipe')).lastRecipe;
  sel.innerHTML = '';
  for (const r of Object.values(recipes)) sel.add(new Option(r.title, r.id));
  if (chosen && recipes[chosen]) sel.value = chosen;
  renderRecipe();
}

function renderRecipe() {
  const r = recipes[$('recipe').value];
  if (!r) return;
  $('recipeInfo').textContent = `v${r.version} (${r.source}) — ${r.description || ''}`;
  $('btnRollback').hidden = !r.canRollback;
  chrome.storage.local.set({ lastRecipe: r.id });
}

async function renderUpdateInfo() {
  const { updateInfo: u } = await chrome.storage.local.get('updateInfo');
  const el = $('updateInfo');
  if (!u) { el.textContent = 'Aggiornamenti non ancora controllati.'; return; }
  if (u.disabled) { el.textContent = 'Aggiornamenti remoti disattivi: imposta l\'URL nelle Impostazioni.'; return; }
  const parts = [`Ultimo controllo ${fmtTime(u.t)}`];
  if (u.updated.length) parts.push(`aggiornate: ${u.updated.join(', ')}`);
  else if (!u.errors.length) parts.push('ricette già aggiornate');
  if (u.errors.length) parts.push(`⚠ ${u.errors.join(' | ')}`);
  el.textContent = parts.join(' — ');
}

$('recipe').addEventListener('change', renderRecipe);
$('btnUpdate').addEventListener('click', async () => {
  $('btnUpdate').disabled = true;
  $('updateInfo').textContent = 'Controllo in corso…';
  await send('checkUpdates');
  await send('clearBadge');
  await loadRecipes();
  await renderUpdateInfo();
  $('btnUpdate').disabled = false;
});
$('btnRollback').addEventListener('click', async () => {
  const res = await send('rollback', { id: $('recipe').value });
  if (!res.ok) $('updateInfo').textContent = res.error;
  await loadRecipes();
});

/* ---------------------------------------------------------------------- CSV */

function setRows(text) {
  rows = parseCsv(text);
  $('csvInfo').textContent = rows.length ? `${rows.length} righe pronte.` : 'Nessuna riga pronta.';
  const prev = $('csvPreview');
  prev.innerHTML = '';
  if (!rows.length) return;
  const cols = Math.max(...rows.slice(0, 5).map((r) => r.length));
  const t = document.createElement('table');
  const head = t.insertRow();
  for (let i = 1; i <= cols; i++) head.appendChild(Object.assign(document.createElement('th'), { textContent: `COL${i}` }));
  for (const r of rows.slice(0, 5)) {
    const tr = t.insertRow();
    for (let i = 0; i < cols; i++) tr.insertCell().textContent = i === 2 ? maskCf(r[i] || '') : r[i] || '';
  }
  prev.appendChild(t);
}
$('csvText').addEventListener('input', (e) => setRows(e.target.value));

/* --------------------------------------------------------------- aiuto (ⓘ) */

/** Ogni <button class="info" data-help="chiave"> apre/chiude sotto di sé il testo di lib/help.js. */
function initHelp() {
  for (const btn of document.querySelectorAll('button.info[data-help]')) {
    const h = HELP[btn.dataset.help];
    if (!h) { btn.hidden = true; continue; }
    btn.type = 'button';
    btn.textContent = 'i';
    btn.title = `Cos'è: ${h.titolo}`;
    btn.setAttribute('aria-label', `Spiegazione: ${h.titolo}`);
    btn.setAttribute('aria-expanded', 'false');
    const box = document.createElement('div');
    box.className = 'helpbox';
    box.hidden = true;
    box.setAttribute('role', 'note');
    box.appendChild(Object.assign(document.createElement('strong'), { textContent: h.titolo }));
    for (const item of h.testo) {
      if (Array.isArray(item)) {
        const ul = document.createElement('ul');
        for (const voce of item) ul.appendChild(Object.assign(document.createElement('li'), { textContent: voce }));
        box.appendChild(ul);
      } else box.appendChild(Object.assign(document.createElement('p'), { textContent: item }));
    }
    (btn.closest('.hd') || btn).after(box);
    btn.addEventListener('click', () => {
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', String(!box.hidden));
    });
  }
}
initHelp();

/* --------------------------------------------------------------- import file */

initCoge({
  useRows(csv) {
    $('csvText').value = csv;
    setRows(csv);
  },
  recipeId: () => $('recipe').value,
  recipeLabel: () => $('recipe').selectedOptions[0]?.textContent || $('recipe').value,
});

/* ------------------------------------------------------------- pagina attiva */

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

async function ensureAccess(tab, recipe) {
  if (!tab?.url || !matchSite(tab.url, recipe.sites)) {
    return `La scheda attiva non è il portale atteso (${recipe.sites.join(', ')}). Apri il form di ricerca e riprova.`;
  }
  const origins = [`${new URL(tab.url).origin}/*`];
  if (await chrome.permissions.contains({ origins })) return null;
  return (await chrome.permissions.request({ origins })) ? null : 'Permesso negato per questo sito.';
}

function showAlert(msg, isError) {
  const a = $('alert');
  a.hidden = !msg;
  a.textContent = msg || '';
  a.classList.toggle('err', !!isError);
}

$('btnHealth').addEventListener('click', async () => {
  showAlert('');
  const recipe = recipes[$('recipe').value];
  const tab = await activeTab();
  const err = await ensureAccess(tab, recipe);
  if (err) return showAlert(err, true);
  const res = await send('health', { tabId: tab.id, recipeId: recipe.id });
  const box = $('health');
  box.hidden = false;
  box.innerHTML = '';
  const line = (ok, text) => {
    const d = document.createElement('div');
    d.className = ok ? '' : 'ko';
    d.textContent = `${ok ? '✅' : '❌'} ${text}`;
    box.appendChild(d);
  };
  if (res?.error) return line(false, res.error);
  line(res.guard, res.guard ? 'Pagina corretta (form riconosciuto)' : 'Form di ricerca NON trovato in questa pagina');
  for (const [name, f] of Object.entries(res.fields)) {
    if (f.skipped) { line(true, `${name}: presente solo nella pagina esito (non verificabile qui)`); continue; }
    line(f.found, f.found
      ? `${name}${f.fallbackIndex > 0 ? ` (trovato col selettore alternativo #${f.fallbackIndex + 1}: aggiornare la ricetta)` : ''}`
      : `${name}: nessun selettore corrisponde (${f.selectors[0]})`);
  }
});

$('btnStart').addEventListener('click', async () => {
  showAlert('');
  if (!rows.length) return showAlert('Nessuna riga pronta: importa un file nel passo 2 (per COGE o xlsx premi poi «Usa nel runner»).', true);
  const recipe = recipes[$('recipe').value];
  const tab = await activeTab();
  const err = await ensureAccess(tab, recipe);
  if (err) return showAlert(err, true);
  const startIdx = Math.max(1, Number($('startRow').value) || 1);
  if (startIdx > rows.length) return showAlert(`Ci sono solo ${rows.length} righe.`, true);
  const res = await send('start', { tabId: tab.id, recipeId: recipe.id, rows, startIdx });
  if (!res?.ok) showAlert(res?.error || 'Avvio non riuscito', true);
});
$('btnPause').addEventListener('click', () => send('pause'));
$('btnResume').addEventListener('click', () => send('resume'));
$('btnSkip').addEventListener('click', () => send('skip'));
$('btnStop').addEventListener('click', () => send('stop'));
$('btnClear').addEventListener('click', () => send('clear').then(() => { state = { status: 'idle', log: [], results: [], stats: {} }; render(); }));

$('btnExport').addEventListener('click', () => {
  const lines = ['riga,cf,importo,esito,ora', ...state.results.map((r) => [r.riga, r.cf, r.importo, r.esito, r.t].join(','))];
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })),
    download: `risultati-morosita-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.csv`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------------------------------------------------------------- impostazioni */

$('btnSaveUrl').addEventListener('click', async () => {
  const url = $('indexUrl').value.trim();
  if (url) {
    const origins = [`${new URL(url).origin}/*`];
    if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }))) {
      $('updateInfo').textContent = 'Permesso negato per il server delle ricette.';
      return;
    }
  }
  await chrome.storage.local.set({ indexUrl: url });
  $('btnUpdate').click();
});

/* ------------------------------------------------------------------- render */

const LABEL = { idle: 'Fermo', running: 'In corso', paused: 'In pausa', done: 'Completato', stopped: 'Arrestato', error: 'Errore' };

function render() {
  const s = state;
  const pill = $('statusPill');
  pill.textContent = LABEL[s.status] || s.status;
  pill.className = `pill ${s.status}`;
  const running = s.status === 'running';
  const paused = s.status === 'paused';
  const active = running || paused;
  $('btnStart').disabled = active;
  $('btnPause').hidden = !running;
  $('btnResume').hidden = !paused;
  $('btnSkip').hidden = !paused;
  $('btnStop').hidden = !active;
  $('btnExport').hidden = !(s.results && s.results.length);
  $('btnClear').hidden = s.status === 'idle' || active;
  if (paused || s.status === 'error') showAlert(s.reason, s.status === 'error' || /INADEMPIENTE/.test(s.reason || ''));
  else if (active) showAlert('');
  const total = s.total || 0;
  const done = Math.min(s.idx || 0, total);
  $('bar').style.width = total ? `${(done / total) * 100}%` : '0';
  $('progressText').textContent = total ? `Riga ${Math.min(done + 1, total)} di ${total}` : '';
  $('stats').textContent = Object.entries(s.stats || {}).map(([k, v]) => `${k}: ${v}`).join(' · ');
  const ol = $('log');
  ol.innerHTML = '';
  for (const e of (s.log || []).slice(-100)) {
    const li = document.createElement('li');
    li.className = e.level;
    li.textContent = `${fmtTime(e.t)}  ${e.msg}`;
    ol.appendChild(li);
  }
  ol.scrollTop = ol.scrollHeight;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.run) { state = changes.run.newValue || { status: 'idle', log: [], results: [], stats: {} }; render(); }
  if (area === 'local' && (changes.recipes || changes.updateInfo)) { loadRecipes().then(renderUpdateInfo); }
});

(async () => {
  $('indexUrl').value = (await chrome.storage.local.get('indexUrl')).indexUrl ?? DEFAULT_INDEX_URL;
  await loadRecipes();
  await renderUpdateInfo();
  state = (await chrome.storage.session.get('run')).run || state;
  render();
  await send('clearBadge');
  send('checkUpdates');
})();
