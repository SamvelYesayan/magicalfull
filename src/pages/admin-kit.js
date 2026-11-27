// Form helpers shared by the sales-platform admin sections (portfolio, pricing, promotions, orders, analytics, team).
// Everything is built with the admin's h() (text via textContent only).
export const LANG_NAMES = { hy: 'Հայերեն', en: 'English' };
export const AMD = (n) => (n === null || n === undefined || n === '' ? '—' : Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' ֏');

export function makeKit(k) {
  const { h } = k;

  /** Text input/textarea bound to obj[key]. opts: {type, rows, max, placeholder, list (array <-> lines)} */
  function input(obj, key, opts = {}) {
    const el = opts.rows ? h('textarea', { rows: opts.rows, maxlength: opts.max || null, placeholder: opts.placeholder || null })
      : h('input', { type: opts.type || 'text', maxlength: opts.max || null, placeholder: opts.placeholder || null, step: opts.step || null, min: opts.min ?? null });
    const v = obj[key];
    el.value = opts.list ? (v || []).join('\n') : v ?? '';
    el.addEventListener('input', () => { obj[key] = opts.list ? el.value.split('\n').map((x) => x.trim()).filter(Boolean) : opts.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value; });
    el.dataset.key = opts.errKey || key;
    return el;
  }
  const check = (obj, key, label) => h('label.ck', {}, h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => { obj[key] = e.target.checked; } }), ' ', label);
  const select = (obj, key, options, { num = false, onchange } = {}) => {
    const el = h('select', { onchange: (e) => { obj[key] = e.target.value === '' ? null : num ? Number(e.target.value) : e.target.value; onchange?.(obj[key]); } },
      options.map(([v, l]) => h('option', { value: v ?? '', selected: String(obj[key] ?? '') === String(v ?? '') }, l)));
    el.dataset.key = key;
    return el;
  };
  const row = (label, el, hint) => h('div.fr', {}, h('label', {}, label), el, hint ? h('small.hint', {}, hint) : null);
  const grid = (...kids) => h('div.fgrid', {}, kids);

  /** Language tabs for an i18n object: fields = [[key, label, opts]]. Mutates i18n[lang][key]. */
  function i18nTabs(i18n, fields, prefix = 'i18n') {
    for (const l of ['hy', 'en']) i18n[l] = i18n[l] || {};
    const body = h('div.i18n-body');
    let cur = 'hy';
    const draw = () => body.replaceChildren(...fields.map(([key, label, opts = {}]) => row(label + (opts.required && cur === 'hy' ? ' *' : ''), input(i18n[cur], key, { ...opts, errKey: `${prefix}.${cur}.${key}` }), opts.hint)));
    const tabs = h('div.ltabs', { role: 'tablist' }, ['hy', 'en'].map((l) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(l === cur), onclick: (e) => { cur = l; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b === e.currentTarget))); draw(); } }, LANG_NAMES[l])));
    draw();
    return h('div.i18n', {}, tabs, body);
  }

  /** Shows server validation errors next to the fields (by data-key) and in a summary line. */
  function showErrors(root, note, err) {
    root.querySelectorAll('.f-err').forEach((x) => x.remove());
    root.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
    note.className = 'msg err';
    const f = err.fields || {};
    const msgs = Object.entries(f);
    note.textContent = msgs.length ? `${err.message} ${msgs.map(([k, v]) => `${k}: ${v}`).join(' · ')}` : err.message;
    for (const [k, v] of msgs) {
      const el = root.querySelector(`[data-key="${CSS.escape(k)}"]`);
      if (el) { el.setAttribute('aria-invalid', 'true'); el.insertAdjacentElement('afterend', h('p.f-err', {}, v)); }
    }
  }
  const ok = (note, text) => { note.className = 'msg'; note.textContent = text; };

  /** HTML5 drag and drop (plus ↑/↓ buttons for keyboard users) for a list of rows with data-id. */
  function sortable(list, onSave) {
    let dragged = null;
    const ids = () => [...list.children].map((r) => Number(r.dataset.id)).filter(Boolean);
    list.querySelectorAll('[data-id]').forEach((r) => {
      r.draggable = true;
      r.addEventListener('dragstart', (e) => { dragged = r; r.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
      r.addEventListener('dragend', () => { r.classList.remove('drag'); dragged = null; onSave(ids()); });
      r.addEventListener('dragover', (e) => { e.preventDefault(); if (!dragged || dragged === r) return; const b = r.getBoundingClientRect(); list.insertBefore(dragged, e.clientY > b.top + b.height / 2 ? r.nextSibling : r); });
      const up = r.querySelector('.mv-up'), dn = r.querySelector('.mv-dn');
      up?.addEventListener('click', () => { if (r.previousElementSibling) { list.insertBefore(r, r.previousElementSibling); onSave(ids()); up.focus(); } });
      dn?.addEventListener('click', () => { if (r.nextElementSibling) { list.insertBefore(r.nextElementSibling, r); onSave(ids()); dn.focus(); } });
    });
  }
  const moveBtns = () => [h('button.mv.mv-up', { type: 'button', 'aria-label': 'Վեր', title: 'Վեր' }, '↑'), h('button.mv.mv-dn', { type: 'button', 'aria-label': 'Վար', title: 'Վար' }, '↓'), h('span.grip', { 'aria-hidden': 'true', title: 'Քաշեք՝ հերթականությունը փոխելու համար' }, '⋮⋮')];

  // datetime-local (browser time) <-> ISO
  const toLocal = (iso) => { if (!iso) return ''; const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
  const fromLocal = (v) => (v ? new Date(v).toISOString() : null);
  function dateTime(obj, key) {
    const el = h('input', { type: 'datetime-local', value: toLocal(obj[key]), onchange: (e) => { obj[key] = fromLocal(e.target.value); } });
    el.dataset.key = key;
    return el;
  }
  /** GET a file through the admin session and save it (CSV export, attachments). */
  async function download(path, fallbackName) {
    const r = await fetch('/api/admin' + path, { credentials: 'same-origin' });
    if (!r.ok) { let d = null; try { d = await r.json(); } catch { /* none */ } throw new Error(d?.error?.message || 'Սխալ'); }
    const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') || '')?.[1] || '') || /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || fallbackName;
    const url = URL.createObjectURL(await r.blob());
    const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return { input, check, select, row, grid, i18nTabs, showErrors, ok, sortable, moveBtns, dateTime, toLocal, fromLocal, download };
}
