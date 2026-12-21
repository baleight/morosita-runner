// Iniettata nella pagina con chrome.scripting.executeScript({func: pageRun}).
// DEVE restare autosufficiente: viene serializzata, quindi non può usare nulla dello scope del modulo.
// Selettori: CSS (default o prefisso "css=") oppure "xpath=...".

export async function pageRun(p) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

  function findAll(sel) {
    try {
      if (sel.startsWith('xpath=')) {
        const snap = document.evaluate(sel.slice(6), document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        const out = [];
        for (let i = 0; i < snap.snapshotLength; i++) out.push(snap.snapshotItem(i));
        return out;
      }
      return Array.from(document.querySelectorAll(sel.startsWith('css=') ? sel.slice(4) : sel));
    } catch (e) {
      return [];
    }
  }
  const resolveAll = (sels) => {
    for (const s of list(sels)) {
      const r = findAll(s);
      if (r.length) return r;
    }
    return [];
  };
  const resolve = (sels) => resolveAll(sels)[0] || null;
  const fieldSel = (name) => (p.fields ? p.fields[name] : null);

  async function waitFor(fn, ms) {
    const end = Date.now() + (ms || 0);
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await sleep(150);
    }
  }

  function fire(el, type) {
    el.dispatchEvent(new Event(type, { bubbles: true }));
  }

  function setText(el, value) {
    el.focus();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, value);
    fire(el, 'input');
    fire(el, 'change');
    // Il portale usa onblur (formattazione importo/CF): se il blur reale non parte (finestra senza focus) lo simuliamo.
    let blurred = false;
    el.addEventListener('blur', () => { blurred = true; }, { once: true });
    el.blur();
    if (!blurred) el.dispatchEvent(new FocusEvent('blur'));
  }

  function textMatches(o) {
    const needle = norm(o.contains || '');
    return findAll(list(o.textIn)[0]).some((el) => norm(el.textContent).includes(needle));
  }

  function outcomeMatches(o, bodyText) {
    let any = false;
    if (o.present) { any = true; if (!resolve(o.present)) return false; }
    if (o.absent) { any = true; if (resolve(o.absent)) return false; }
    if (o.bodyContains) {
      any = true;
      if (!list(o.bodyContains).some((t) => bodyText.includes(norm(t)))) return false;
    }
    if (o.textIn) { any = true; if (!textMatches(o)) return false; }
    return any;
  }

  if (p.mode === 'guard') {
    return { ok: !!(await waitFor(() => resolve(p.guard.present), p.waitMs)) };
  }

  if (p.mode === 'health') {
    const fields = {};
    for (const [name, sels] of Object.entries(p.fields)) {
      const l = list(sels);
      if ((p.skip || []).includes(name)) { fields[name] = { found: true, skipped: true, fallbackIndex: 0, selectors: l }; continue; }
      let idx = -1;
      for (let i = 0; i < l.length; i++) { if (findAll(l[i]).length) { idx = i; break; } }
      fields[name] = { found: idx >= 0, fallbackIndex: idx, selectors: l };
    }
    return { guard: !!resolve(p.guard.present), fields, url: location.href };
  }

  if (p.mode === 'click') {
    const el = await waitFor(() => resolve(fieldSel(p.field)), p.waitMs);
    if (!el) return { ok: false, code: 'missing_field', field: p.field };
    setTimeout(() => el.click(), 150); // differito: la navigazione non deve troncare la risposta
    return { ok: true };
  }

  if (p.mode === 'outcome') {
    const end = Date.now() + (p.waitMs || 0);
    for (;;) {
      const bodyText = norm(document.body ? document.body.textContent : '');
      for (let i = 0; i < p.outcomes.length; i++) {
        if (outcomeMatches(p.outcomes[i], bodyText)) return { matched: p.outcomes[i].name, index: i };
      }
      if (Date.now() >= end) return { matched: null };
      await sleep(200);
    }
  }

  if (p.mode === 'fill') {
    const done = [];
    for (const step of p.steps) {
      if (step.do === 'wait') { await sleep(step.ms || 0); continue; }
      const value = step.value == null ? '' : String(step.value);
      const els = await waitFor(() => {
        const r = step.all ? resolveAll(fieldSel(step.field)) : [resolve(fieldSel(step.field))];
        return r[0] ? r : null;
      }, step.waitMs == null ? 1500 : step.waitMs);
      if (!els) {
        if (step.optional) { done.push(`${step.do}:${step.field}=assente(ok)`); continue; }
        return { ok: false, code: 'missing_field', field: step.field, done };
      }
      const el = els[0];
      if (step.do === 'type') {
        setText(el, value);
      } else if (step.do === 'select') {
        const opt = Array.from(el.options || []).find((o) => o.value === value && o.value !== '');
        if (!opt) return { ok: false, code: 'bad_option', field: step.field, value, done };
        el.value = value;
        fire(el, 'input');
        fire(el, 'change');
      } else if (step.do === 'check') {
        for (const c of els) {
          if (c.disabled) continue;
          if (!c.checked) c.click();
          if (!c.checked) { c.checked = true; fire(c, 'change'); }
        }
      } else if (step.do === 'click') {
        setTimeout(() => el.click(), 150);
        done.push(`click:${step.field}`);
        return { ok: true, clicked: true, done };
      }
      done.push(`${step.do}:${step.field}`);
    }
    return { ok: true, clicked: false, done };
  }

  return { ok: false, code: 'unknown_mode' };
}
