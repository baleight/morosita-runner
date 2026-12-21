// Service worker: aggiornamento ricette + macchina a stati che compila il form riga per riga.
import { pageRun } from './lib/inject.js';
import { DEFAULT_INDEX_URL } from './lib/config.js';
import { PUBLIC_KEY } from './lib/pubkey.js';
import {
  buildValues, compareVersions, fillTemplate, sha256Hex, validateRecipe, verifySignature,
} from './lib/util.js';

const EXT_VERSION = chrome.runtime.getManifest().version;
const DEFAULT_FALLBACK = {
  name: 'non_previsto',
  message: 'Riga {riga} (CF {cf}): esito non previsto. Controlla manualmente.',
  then: ['pause', 'next'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Quante volte, per la stessa riga, un esito con `recheck` (es. conferma dati) può eseguire l'azione e rileggere la pagina. */
const MAX_RECHECK = 2;

chrome.runtime.onInstalled.addListener(() => { setup(); });
chrome.runtime.onStartup.addListener(() => { setup(); });
function setup() {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.alarms.create('recipe-update', { delayInMinutes: 1, periodInMinutes: 30 });
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'recipe-update') checkUpdates(); });

/* ------------------------------------------------------------------ ricette */

const local = {
  get: async (k, d) => (await chrome.storage.local.get(k))[k] ?? d,
  set: (k, v) => chrome.storage.local.set({ [k]: v }),
};

async function bundledRecipes() {
  const ids = await (await fetch(chrome.runtime.getURL('recipes/index.json'))).json();
  const out = {};
  for (const id of ids) out[id] = await (await fetch(chrome.runtime.getURL(`recipes/${id}.json`))).json();
  return out;
}

/** Ricetta valida più recente tra quella scaricata e quella "di fabbrica". */
async function effectiveRecipes() {
  const bundled = await bundledRecipes();
  const stored = await local.get('recipes', {});
  const out = {};
  for (const id of new Set([...Object.keys(bundled), ...Object.keys(stored)])) {
    const s = stored[id]?.current;
    const b = bundled[id];
    if (!s && !b) continue;
    const useStored = s && (!b || compareVersions(s.version, b.version) >= 0);
    out[id] = {
      recipe: useStored ? s : b,
      source: useStored ? 'remota' : 'di fabbrica',
      canRollback: !!(useStored && stored[id]),
    };
  }
  return out;
}

async function getRecipe(id) {
  const r = (await effectiveRecipes())[id];
  if (!r) throw new Error(`Ricetta '${id}' non trovata`);
  return r.recipe;
}

async function checkUpdates() {
  const info = { t: Date.now(), updated: [], errors: [], disabled: false };
  const indexUrl = await local.get('indexUrl', DEFAULT_INDEX_URL);
  if (!indexUrl) {
    info.disabled = true;
  } else {
    try {
      const res = await fetch(indexUrl, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const index = await res.json();
      const entries = Array.isArray(index) ? index : index.recipes || [];
      const current = await effectiveRecipes();
      const stored = await local.get('recipes', {});
      for (const e of entries) {
        try {
          const cur = current[e.id]?.recipe;
          if (cur && compareVersions(e.version, cur.version) <= 0) continue;
          if (stored[e.id]?.ignore && compareVersions(e.version, stored[e.id].ignore) <= 0) continue;
          if (e.minExtension && compareVersions(EXT_VERSION, e.minExtension) < 0) {
            throw new Error(`richiede l'estensione ${e.minExtension} (installata ${EXT_VERSION}): aggiorna l'estensione`);
          }
          const r = await fetch(new URL(e.url, indexUrl), { cache: 'no-cache' });
          if (!r.ok) throw new Error(`download HTTP ${r.status}`);
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (e.sha256 && (await sha256Hex(bytes)) !== e.sha256) throw new Error('hash SHA-256 non corrispondente: ricetta scartata');
          if (PUBLIC_KEY) {
            if (!e.sig) throw new Error('firma mancante: ricetta scartata');
            if (!(await verifySignature(bytes, e.sig, PUBLIC_KEY))) throw new Error('firma NON valida: ricetta scartata');
          }
          const recipe = JSON.parse(new TextDecoder().decode(bytes));
          const errs = validateRecipe(recipe);
          if (errs.length) throw new Error(`ricetta non valida: ${errs.join('; ')}`);
          if (recipe.id !== e.id || recipe.version !== e.version) throw new Error('id/versione non coincidono con index.json');
          const all = await local.get('recipes', {});
          all[e.id] = { current: recipe, previous: cur || null, ignore: null };
          await local.set('recipes', all);
          info.updated.push(`${e.id} → ${e.version}`);
        } catch (err) {
          info.errors.push(`${e.id}: ${err.message}`);
        }
      }
    } catch (err) {
      info.errors.push(`index: ${err.message}`);
    }
  }
  await local.set('updateInfo', info);
  if (info.updated.length) {
    chrome.action.setBadgeText({ text: 'NEW' });
    chrome.action.setBadgeBackgroundColor({ color: '#1a56db' });
  }
  return info;
}

async function rollback(id) {
  const all = await local.get('recipes', {});
  const s = all[id];
  if (!s) return { ok: false, error: 'Nessuna ricetta scaricata da ripristinare' };
  const bad = s.current.version;
  if (s.previous) all[id] = { current: s.previous, previous: null, ignore: bad };
  else all[id] = { ignore: bad };
  if (!all[id].current) delete all[id].current;
  await local.set('recipes', all);
  return { ok: true };
}

/* -------------------------------------------------------------------- stato */

const IDLE = { status: 'idle', idx: 0, phase: 'fill', pending: [], reason: '', log: [], stats: {}, results: [] };
let chain = Promise.resolve();
let driving = false;

async function loadState() {
  return (await chrome.storage.session.get('run')).run || { ...IDLE };
}
/** Read-modify-write serializzato. fn(stato) → oggetto parziale da unire, oppure null per non scrivere. */
function mutate(fn) {
  chain = chain.then(async () => {
    const s = await loadState();
    const patch = fn(s);
    if (!patch) return s;
    const next = { ...s, ...patch };
    await chrome.storage.session.set({ run: next });
    return next;
  }).catch((e) => { console.error(e); return loadState(); });
  return chain;
}
const whileRunning = (fn) => (s) => (s.status === 'running' ? fn(s) : null);
const log = (msg, level = 'info') => mutate((s) => ({ log: [...s.log, { t: Date.now(), level, msg }].slice(-300) }));
const loadRows = async () => (await chrome.storage.session.get('runRows')).runRows || [];

function badge(text, color) {
  chrome.action.setBadgeText({ text });
  if (color) chrome.action.setBadgeBackgroundColor({ color });
}

async function pauseNow(reason, pending, level = 'warn') {
  await mutate(whileRunning(() => ({
    status: 'paused', reason, pending: pending || [],
  })));
  await log(reason, level);
  badge('PAUS', '#d97706');
  chrome.notifications.create({
    type: 'basic', iconUrl: 'icons/icon128.png', title: 'Morosità Runner — in pausa', message: reason.slice(0, 250),
  });
}

/* --------------------------------------------------------- comunicazione tab */

async function execInTab(tabId, payload) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: pageRun, args: [payload] });
  return r?.result;
}

function waitNavigation(tabId, startWaitMs = 2000, totalMs = 15000) {
  return new Promise((resolve) => {
    let loading = false;
    let done = false;
    let t1;
    let t2;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(t1);
      clearTimeout(t2);
      resolve(loading);
    };
    const listener = (id, info) => {
      if (id !== tabId) return;
      if (info.status === 'loading') { loading = true; clearTimeout(t1); }
      if (info.status === 'complete' && loading) finish();
    };
    chrome.tabs.onUpdated.addListener(listener);
    t1 = setTimeout(finish, startWaitMs);
    t2 = setTimeout(finish, totalMs);
  });
}

async function guardOk(tabId, recipe) {
  const end = Date.now() + (recipe.timing?.guardWaitMs ?? 4000);
  do {
    try {
      const r = await execInTab(tabId, { mode: 'guard', guard: recipe.guard, fields: recipe.fields, waitMs: 500 });
      if (r?.ok) return true;
    } catch { await sleep(300); }
  } while (Date.now() < end);
  return false;
}

/* ------------------------------------------------------------------- driver */

async function drive() {
  if (driving) return;
  driving = true;
  badge('RUN', '#059669');
  try {
    for (;;) {
      const s = await loadState();
      if (s.status !== 'running') break;
      const rows = await loadRows();
      if (s.idx >= rows.length) {
        await mutate(whileRunning(() => ({ status: 'done', reason: '' })));
        await log(`CICLO COMPLETATO: elaborate tutte le righe del CSV (${rows.length}).`, 'ok');
        badge('OK', '#059669');
        break;
      }
      const recipe = await getRecipe(s.recipeId);
      const timing = recipe.timing || {};
      const row = rows[s.idx];
      const values = buildValues(row, recipe.columns, s.idx + 1);

      if (s.pending.length) {
        const [action, ...rest] = s.pending;
        const after = await mutate(whileRunning(() => ({ pending: rest })));
        if (after.status !== 'running') continue;
        await runAction(action, s, recipe, values, rest);
        continue;
      }

      if (s.phase === 'fill') {
        if (!(await guardOk(s.tabId, recipe))) {
          await pauseNow(recipe.guard.message || 'Pagina non corretta: torna sul form di ricerca e premi Riprendi.', []);
          continue;
        }
        const missing = (recipe.required || []).filter((k) => !values[k]);
        if (missing.length) {
          await recordResult(s, values, 'riga_incompleta');
          await pauseNow(`Riga ${values.riga}: campi mancanti nel CSV (${missing.join(', ')}). Riga saltata dopo Riprendi.`, ['next']);
          continue;
        }
        await log(`Riga ${values.riga} → CF ${values.cf}, id ${values.protocollo}, importo ${values.importo}`);
        const steps = recipe.steps.map((st) => ({ ...st, value: fillTemplate(st.value, values) }));
        let res;
        try {
          res = await execInTab(s.tabId, { mode: 'fill', fields: recipe.fields, steps });
        } catch (err) {
          await pauseNow(`Impossibile operare sulla scheda (${err.message}). Controlla di essere sulla pagina del portale e premi Riprendi.`, []);
          continue;
        }
        if (!res?.ok) {
          if (res?.code === 'bad_option') {
            await recordResult(s, values, 'tipo_non_valido');
            await pauseNow(`Riga ${values.riga}: valore '${res.value}' non valido per il campo '${res.field}' (colonna 2 del CSV: F = persona fisica, G = persona giuridica). Riga saltata dopo Riprendi.`, ['next']);
          } else {
            await pauseNow(`Campo '${res?.field ?? '?'}' non trovato nella pagina: il portale potrebbe essere cambiato. Usa "Verifica pagina", poi "Controlla aggiornamenti". Riprendi rielabora la stessa riga.`, []);
          }
          continue;
        }
        await mutate(whileRunning(() => ({ phase: 'outcome' })));
        if (res.clicked) await waitNavigation(s.tabId, 2000);
        continue;
      }

      // phase === 'outcome'
      const deadline = Date.now() + (timing.waitOutcomeMs ?? 6000);
      let hit = null;
      while (Date.now() < deadline) {
        if ((await loadState()).status !== 'running') break;
        try {
          const r = await execInTab(s.tabId, { mode: 'outcome', outcomes: recipe.outcomes, waitMs: 1200 });
          if (r?.matched) { hit = r; break; }
        } catch { await sleep(300); }
      }
      if ((await loadState()).status !== 'running') break;
      const outcome = hit ? recipe.outcomes[hit.index] : recipe.fallback || DEFAULT_FALLBACK;
      const msg = fillTemplate(outcome.message || '', values);
      if (outcome.then.includes('recheck')) {
        // Pagina intermedia (es. conferma dati): si esegue l'azione e si rilegge la pagina, senza registrare l'esito.
        if ((s.rechecks || 0) < MAX_RECHECK) {
          await log(`Riga ${values.riga}: ${outcome.name.toUpperCase()} → azione automatica e nuova lettura della pagina`);
          await mutate(whileRunning(() => ({ phase: 'fill', pending: [...outcome.then], reason: msg, rechecking: outcome.name })));
          continue;
        }
        await recordResult(s, values, outcome.name);
        await log(`Riga ${values.riga}: esito ${outcome.name.toUpperCase()} (ancora presente dopo ${MAX_RECHECK} tentativi)`, 'warn');
        await mutate(whileRunning(() => ({ phase: 'fill', pending: ['pause', 'next'], reason: msg })));
        continue;
      }
      await recordResult(s, values, outcome.name);
      await log(`Riga ${values.riga}: esito ${outcome.name.toUpperCase()}`, outcome.name === 'adempiente' ? 'ok' : 'warn');
      await mutate(whileRunning(() => ({ phase: 'fill', pending: [...outcome.then], reason: msg })));
    }
  } catch (err) {
    await mutate((s) => ({ status: 'error', reason: String(err.message || err) }));
    await log(`ERRORE: ${err.message || err}`, 'error');
    badge('ERR', '#dc2626');
  } finally {
    driving = false;
  }
}

async function recordResult(s, values, outcome) {
  await mutate(whileRunning((st) => ({
    results: [...st.results, { riga: values.riga, cf: values.cf || '', importo: values.importo || '', esito: outcome, t: new Date().toISOString() }],
    stats: { ...st.stats, [outcome]: (st.stats[outcome] || 0) + 1 },
  })));
}

async function runAction(action, s, recipe, values, rest) {
  if (action === 'next') {
    await mutate(whileRunning((st) => ({ idx: st.idx + 1, phase: 'fill', reason: '', rechecks: 0, rechecking: null })));
  } else if (action === 'recheck') {
    await mutate(whileRunning((st) => ({ phase: 'outcome', reason: '', rechecks: (st.rechecks || 0) + 1 })));
  } else if (action === 'pause') {
    const cur = await loadState();
    await pauseNow(cur.reason || `Pausa alla riga ${values.riga}.`, rest, cur.reason?.startsWith('SOGGETTO INADEMPIENTE') ? 'error' : 'warn');
  } else if (action.startsWith('click:')) {
    const field = action.slice(6);
    let r;
    try {
      r = await execInTab(s.tabId, { mode: 'click', fields: recipe.fields, field, waitMs: 2000 });
    } catch { r = { ok: false }; }
    if (!r?.ok) {
      if (rest.includes('recheck')) {
        // Azione automatica non riuscita: si registra l'esito intermedio e dopo Riprendi si passa alla riga successiva.
        const cur = await loadState();
        await recordResult(s, values, cur.rechecking || 'non_previsto');
        await pauseNow(`Riga ${values.riga} (CF ${values.cf}): pulsante '${field}' non trovato, conferma automatica non riuscita. Conferma manualmente, torna al form di ricerca e premi Riprendi.`, ['next']);
        return;
      }
      await pauseNow(`Riga ${values.riga}: pulsante '${field}' non trovato. Torna manualmente al form di ricerca e premi Riprendi.`, rest);
      return;
    }
    await waitNavigation(s.tabId, 2000);
    await sleep(recipe.timing?.afterNewSearchMs ?? 500);
  }
}

/* --------------------------------------------------------------- messaggi UI */

const handlers = {
  async getRecipes() {
    const eff = await effectiveRecipes();
    return Object.fromEntries(Object.entries(eff).map(([id, v]) => [id, {
      id, title: v.recipe.title, version: v.recipe.version, description: v.recipe.description,
      sites: v.recipe.sites, source: v.source, canRollback: v.canRollback,
    }]));
  },
  async recipeDetail({ id }) { return getRecipe(id); },
  checkUpdates() { return checkUpdates(); },
  rollback({ id }) { return rollback(id); },
  clearBadge() { chrome.action.setBadgeText({ text: '' }); return { ok: true }; },
  async health({ tabId, recipeId }) {
    const recipe = await getRecipe(recipeId);
    return execInTab(tabId, { mode: 'health', fields: recipe.fields, guard: recipe.guard, skip: recipe.healthSkip });
  },
  async start({ tabId, recipeId, rows, startIdx }) {
    const cur = await loadState();
    if (cur.status === 'running') return { ok: false, error: 'Esecuzione già in corso' };
    await chrome.storage.session.set({ runRows: rows });
    await chrome.storage.session.set({
      run: {
        ...IDLE, status: 'running', tabId, recipeId, idx: Math.max(0, (startIdx || 1) - 1), total: rows.length,
        startedAt: Date.now(), log: [{ t: Date.now(), level: 'info', msg: `Avvio: ${rows.length} righe, ricetta ${recipeId}` }],
      },
    });
    drive();
    return { ok: true };
  },
  async pause() {
    await mutate(whileRunning(() => ({ status: 'paused', reason: 'Messa in pausa manualmente.' })));
    badge('PAUS', '#d97706');
    return { ok: true };
  },
  async resume() {
    await mutate((s) => (s.status === 'paused' ? { status: 'running', reason: '' } : null));
    chrome.action.setBadgeText({ text: '' });
    drive();
    return { ok: true };
  },
  async skip() {
    await mutate((s) => (s.status === 'paused' ? { idx: s.idx + 1, phase: 'fill', pending: [], status: 'running', reason: '', rechecks: 0, rechecking: null } : null));
    drive();
    return { ok: true };
  },
  async stop() {
    await mutate((s) => (['running', 'paused'].includes(s.status) ? { status: 'stopped', reason: '' } : null));
    await log('Arrestato dall\'utente.');
    chrome.action.setBadgeText({ text: '' });
    return { ok: true };
  },
  async clear() {
    await chrome.storage.session.remove(['run', 'runRows']);
    chrome.action.setBadgeText({ text: '' });
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const h = handlers[msg?.type];
  if (!h) return false;
  Promise.resolve(h(msg)).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e.message || e) }));
  return true;
});

// Se il service worker viene ricreato mentre stava girando, riparte dallo stato salvato.
loadState().then((s) => { if (s.status === 'running') drive(); });
