// Admin panel: «Ամանորյա ձևավորում» (Christmas Mode). Edits a DRAFT; visitors see only what is published.
// The main on/off switch, tracks and images apply immediately. Every rule is enforced on the server
// (server/christmas.js, shared/christmas.js); this file only renders. Text goes through textContent.
import '../admin-christmas.css';
import { TEXT_FIELDS, normalizeSettings } from '../../shared/christmas.js';

const SUBTABS = [['general', 'Ընդհանուր'], ['visual', 'Ձևավորում'], ['texts', 'Տեքստեր և թարգմանություններ'], ['music', 'Երաժշտություն'], ['promo', 'Ակցիա'], ['assets', 'Պատկերներ'], ['audit', 'Ակտիվություն']];
const TEXT_LABELS = {
  badge: 'Պիտակ (վերնագրի վերևում)', headline: 'Գլխավոր վերնագիր', subtitle: 'Ենթավերնագիր', ctaPrimary: 'Հիմնական կոճակ («Ծառայություններ»)', ctaSecondary: 'Երկրորդ կոճակ («Կապ»)',
  countdownTitle: 'Հետհաշվարկի վերնագիր', countdownDone: 'Տեքստ հետհաշվարկի ավարտից հետո', giftTeaser: 'Նվերի հրավեր', giftButton: 'Նվերի կոճակ',
  giftTitle: 'Նվերի վերնագիր', giftMessage: 'Նվերի ուղերձ', giftSignature: 'Ստորագրություն', footerGreeting: 'Շնորհավորանք կայքի ստորին հատվածում', partnersTitle: 'Գործընկերների շնորհակալական տող',
  promoTitle: 'Ակցիայի վերնագիր', promoText: 'Ակցիայի նկարագրություն', promoCta: 'Կոճակի տեքստ',
};
const PROMO_TEXTS = ['promoTitle', 'promoText', 'promoCta'];
const AUDIT = {
  'draft.save': 'Սևագրի պահպանում', publish: 'Հրապարակում', 'draft.reset_defaults': 'Լռելյայն կարգավորումների վերականգնում (սևագիր)', 'mode.switch': 'Միացում / անջատում',
  'track.upload': 'Ձայնագրության վերբեռնում', 'track.update': 'Ձայնագրության փոփոխություն', 'track.reorder': 'Ձայնագրությունների հերթականություն', 'track.delete': 'Ձայնագրության ջնջում',
  'asset.upload': 'Պատկերի վերբեռնում', 'asset.update': 'Պատկերի փոփոխություն', 'asset.delete': 'Պատկերի ջնջում',
};
const MODE_LABEL = { off: 'Անջատված', on: 'Միացված (ձեռքով)', schedule: 'Ըստ ժամանակացույցի' };

// Dates are entered and shown in Yerevan time (UTC+4, no daylight saving), whatever the admin's computer is set to.
const YEREVAN_MS = 4 * 3600_000;
const toInput = (iso) => (iso ? new Date(Date.parse(iso) + YEREVAN_MS).toISOString().slice(0, 16) : '');
const fromInput = (v) => (v ? new Date(v + ':00+04:00').toISOString() : null);
// Armenian month names spelled out: many browsers have no hy-AM locale data and would fall back to another language.
const MONTHS = ['հունվարի', 'փետրվարի', 'մարտի', 'ապրիլի', 'մայիսի', 'հունիսի', 'հուլիսի', 'օգոստոսի', 'սեպտեմբերի', 'հոկտեմբերի', 'նոյեմբերի', 'դեկտեմբերի'];
const parts = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Yerevan' });
function when(iso) { try { const p = Object.fromEntries(parts.formatToParts(new Date(iso)).map((x) => [x.type, x.value])); return `${Number(p.day)} ${MONTHS[p.month - 1]} ${p.year}, ${p.hour}:${p.minute}`; } catch { return iso || ''; } }
const ui = { sub: 'general', draft: null, server: null, dirty: false, auditPage: 1 };
const clone = (o) => JSON.parse(JSON.stringify(o));

export async function viewChristmas(box, kit) {
  const { h, api } = kit;
  let st;
  try { st = await api('/christmas'); } catch (e) { if (e.message !== 'auth') box.append(h('div.empty', {}, e.message)); return; }
  ui.server = st;
  if (!ui.draft || !ui.dirty) { ui.draft = clone(st.draft); ui.dirty = false; }
  render(box, kit);
}

function render(box, kit) {
  const { h } = kit;
  const st = ui.server;
  const body = h('div.xa-body');
  const errs = {};
  const tabs = h('div.subtabs', { role: 'tablist', 'aria-label': 'Ամանորյա ձևավորում' }, SUBTABS.map(([k, label]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': ui.sub === k, onclick: () => { ui.sub = k; box.replaceChildren(); render(box, kit); } }, label)));
  box.replaceChildren(statusPanel(box, kit, st), tabs, body);
  const badge = document.querySelector('.adm .tab b.xa-on, .adm .tab b.xa-off'); // keep the main tab's live badge in sync
  if (badge) { badge.className = st.status.active ? 'xa-on' : 'xa-off'; badge.textContent = st.status.active ? 'Ակտիվ' : 'Անջատված'; }
  const views = { general, visual, texts, music, promo, assets, audit };
  views[ui.sub](body, kit, errs, box);
  if (['general', 'visual', 'texts', 'promo'].includes(ui.sub)) body.append(actionBar(box, kit, errs));
}

// ---------- status dashboard -------------------------------------------------
function statusPanel(box, kit, st) {
  const { h, api } = kit;
  const pub = st.published, on = st.status.active;
  const enabledTracks = st.tracks.filter((t) => t.enabled).length;
  const note = h('p.msg', { role: 'status' });
  const sw = async (mode) => {
    if (mode === 'on' && !(await confirm(kit, 'Միացնե՞լ ամանորյա ձևավորումը', 'Ձևավորումն անմիջապես կերևա կայքի բոլոր այցելուներին՝ վերջին հրապարակված կարգավորումներով։ Այն ցանկացած պահի կարող եք անջատել։', 'Միացնել'))) return;
    try { ui.server = await api('/christmas/mode', { method: 'POST', body: { mode } }); if (!ui.dirty) ui.draft = clone(ui.server.draft); else ui.draft.mode = mode; render(box, kit); }
    catch (e) { if (e.message !== 'auth') { note.className = 'msg err'; note.textContent = e.message; } }
  };
  const target = Date.parse(pub.visual.countdownTarget), left = target - (Date.now() + (Date.parse(st.serverTime) - Date.now()));
  const cd = !pub.visual.countdown ? 'Անջատված' : left <= 0 ? 'Ավարտված է' : `${Math.floor(left / 86400000)} օր ${Math.floor((left % 86400000) / 3600000)} ժամ`;
  return h('div.xa-status', {},
    h('div.xa-card.xa-live' + (on ? '.on' : ''), {},
      h('span.xa-k', {}, 'Կայքում'),
      h('b.xa-v', {}, h('i.xa-dot', { 'aria-hidden': 'true' }), on ? 'Ակտիվ է' : 'Ակտիվ չէ'),
      h('span.xa-s', {}, `${st.status.label}`),
      st.status.nextChange ? h('span.xa-s', {}, `Հաջորդ փոփոխությունը՝ ${when(st.status.nextChange)}`) : null,
      h('div.xa-acts', {}, on ? h('button.btn.sm', { type: 'button', onclick: () => sw('off') }, 'Անջատել հիմա') : h('button.btn.sm.p', { type: 'button', onclick: () => sw('on') }, 'Միացնել հիմա'))),
    h('div.xa-card' + (st.hasUnpublished ? '.warn' : ''), {},
      h('span.xa-k', {}, 'Սևագիր'),
      h('b.xa-v', {}, st.hasUnpublished ? 'Կան չհրապարակված փոփոխություններ' : 'Բոլորը հրապարակված է'),
      h('span.xa-s', {}, st.publishedAt ? `Վերջին հրապարակումը՝ ${when(st.publishedAt)}` : 'Դեռ չի հրապարակվել'),
      st.updatedBy ? h('span.xa-s', {}, `Վերջին փոփոխությունը՝ ${st.updatedBy}, ${when(st.updatedAt)}`) : null,
      h('div.xa-acts', {}, h('a.btn.sm', { href: '/?christmas-preview=1', target: '_blank', rel: 'noopener', title: 'Սևագիրը կայքում՝ միայն Ձեզ համար' }, 'Նախադիտել'),
        h('button.btn.sm.p', { type: 'button', disabled: !st.hasUnpublished || ui.dirty, title: ui.dirty ? 'Նախ պահպանեք սևագիրը' : null, onclick: () => publish(box, kit, note) }, 'Հրապարակել'))),
    h('div.xa-card' + (enabledTracks ? '' : '.warn'), {},
      h('span.xa-k', {}, 'Երաժշտություն'),
      h('b.xa-v', {}, `${enabledTracks} / ${st.tracks.length} ձայնագրություն միացված`),
      h('span.xa-s', {}, !pub.music.enabled ? 'Երաժշտությունն անջատված է' : enabledTracks ? `Ձայնի ուժգնություն՝ ${pub.music.volume}%${pub.music.autoplay ? ' · ավտոմատ մեկնարկ' : ''}` : 'Նվագարկիչը թաքնված է, քանի դեռ միացված ձայնագրություն չկա')),
    h('div.xa-card', {},
      h('span.xa-k', {}, 'Հետհաշվարկ'),
      h('b.xa-v', {}, cd),
      h('span.xa-s', {}, `Մինչև ${when(pub.visual.countdownTarget)} (Երևան)`)),
    note);
}

async function publish(box, kit, note) {
  try { ui.server = await kit.api('/christmas/publish', { method: 'POST' }); ui.draft = clone(ui.server.draft); ui.dirty = false; render(box, kit); flash(box, 'Հրապարակված է։ Կայքում փոփոխությունները կերևան մոտ 15 վայրկյանի ընթացքում, առանց վերագործարկման։'); }
  catch (e) { if (e.message === 'auth') return; note.className = 'msg err'; note.textContent = [e.message, ...Object.values(e.fields || {})].join(' '); }
}
function flash(box, text) { const p = box.querySelector('.xa-status .msg'); if (p) { p.className = 'msg'; p.textContent = text; } }

function actionBar(box, kit, errs) {
  const { h, api } = kit;
  const note = h('p.msg', { role: 'status' });
  const save = async (andPublish) => {
    note.className = 'msg'; note.textContent = '';
    Object.values(errs).forEach((e) => { e.textContent = ''; e.classList.remove('on'); });
    const local = normalizeSettings(ui.draft);
    if (!local.ok) return showErrors(errs, local.errors, note);
    try {
      ui.server = await api('/christmas/draft', { method: 'PUT', body: { settings: ui.draft } });
      ui.dirty = false;
      if (andPublish) { ui.server = await api('/christmas/publish', { method: 'POST' }); }
      ui.draft = clone(ui.server.draft);
      render(box, kit);
      flash(box, andPublish ? 'Պահպանված և հրապարակված է։ Կայքում փոփոխությունները կերևան մոտ 15 վայրկյանի ընթացքում։' : 'Սևագիրը պահպանված է։ Ստուգեք «Նախադիտել» կոճակով, ապա հրապարակեք։');
    } catch (e) { if (e.message === 'auth') return; showErrors(errs, e.fields || {}, note, e.message); }
  };
  return h('div.xa-bar', {}, h('span.xa-dirty', {}, ui.dirty ? 'Չպահպանված փոփոխություններ' : ''),
    h('button.btn', { type: 'button', onclick: () => save(false) }, 'Պահպանել սևագիրը'),
    h('button.btn.p', { type: 'button', onclick: () => save(true) }, 'Պահպանել և հրապարակել'), note);
}
function showErrors(errs, fields, note, msg) {
  let first = null;
  for (const [k, m] of Object.entries(fields)) { const e = errs[k]; if (e) { e.textContent = m; e.classList.add('on'); first ||= e; } }
  note.className = 'msg err';
  note.textContent = msg || 'Խնդրում ենք ուղղել նշված դաշտերը։';
  const unseen = Object.keys(fields).filter((k) => !errs[k]).map((k) => fields[k]);
  if (unseen.length) note.textContent += ' ' + unseen.join(' ');
  first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ---------- small form helpers ---------------------------------------------
const get = (path) => path.split('.').reduce((o, k) => o?.[k], ui.draft);
function set(path, v) { const ks = path.split('.'); let o = ui.draft; ks.slice(0, -1).forEach((k) => { o = o[k]; }); o[ks.at(-1)] = v; markDirty(); }
function markDirty() { ui.dirty = true; document.querySelectorAll('.xa-dirty').forEach((e) => { e.textContent = 'Չպահպանված փոփոխություններ'; }); }
let uid = 0;
function errEl(h, errs, key) { const e = h('div.err', { role: 'alert' }); errs[key] = e; return e; }
function toggle(h, path, label, help) {
  const id = 'xa-t' + (++uid);
  const input = h('input', { type: 'checkbox', id, role: 'switch', checked: !!get(path), onchange: (e) => set(path, e.target.checked) });
  return h('div.xa-tg', {}, h('label', { for: id }, input, h('span.xa-sw', { 'aria-hidden': 'true' }), h('span', {}, label)), help ? h('p.help', {}, help) : null);
}
function field(h, errs, path, label, input, help) {
  input.id ||= 'xa-f' + (++uid);
  return h('div', {}, h('label', { for: input.id }, label), input, help ? h('p.help', {}, help) : null, errEl(h, errs, path));
}
function dateInput(h, path) { return h('input', { type: 'datetime-local', value: toInput(get(path)), onchange: (e) => set(path, fromInput(e.target.value)) }); }
function rangeInput(h, path, min, max, unit = '') {
  const out = h('output', {}, `${get(path)}${unit}`);
  const r = h('input', { type: 'range', min, max, step: 1, value: get(path), oninput: (e) => { set(path, Number(e.target.value)); out.textContent = `${e.target.value}${unit}`; } });
  return h('div.xa-range', {}, r, out);
}
const section = (h, title, ...kids) => h('section.xa-sec', {}, h('h3', {}, title), ...kids);

// ---------- tabs ----------------------------------------------------------------
function general(box, kit, errs, root) {
  const { h } = kit;
  const modes = h('div.xa-modes', { role: 'radiogroup', 'aria-label': 'Ռեժիմ' }, Object.entries(MODE_LABEL).map(([k, label]) =>
    h('label.xa-mode' + (ui.draft.mode === k ? '.sel' : ''), {}, h('input', { type: 'radio', name: 'xa-mode', value: k, checked: ui.draft.mode === k, onchange: () => { set('mode', k); root.replaceChildren(); render(root, kit); } }),
      h('b', {}, label), h('span', {}, { off: 'Ձևավորումը չի ցուցադրվում։', on: 'Ակտիվ է հրապարակումից անմիջապես հետո, մինչև անջատելը։', schedule: 'Ավտոմատ միանում և անջատվում է նշված ժամերին։' }[k]))));
  box.append(
    section(h, 'Ռեժիմ', modes, errEl(h, errs, 'mode'),
      ui.draft.mode === 'schedule' ? h('div.frm', {},
        field(h, errs, 'scheduleStart', 'Ակտիվացում (Երևանի ժամանակով)', dateInput(h, 'scheduleStart')),
        field(h, errs, 'scheduleEnd', 'Ապաակտիվացում (Երևանի ժամանակով)', dateInput(h, 'scheduleEnd'), 'Դատարկ թողնելու դեպքում ձևավորումը կմնա ակտիվ մինչև ձեռքով անջատելը։')) : null,
      h('p.help', {}, 'Ռեժիմի փոփոխությունը կայքում կերևա հրապարակելուց հետո։ Արագ միացնելու կամ անջատելու համար օգտագործեք վերևի «Միացնել հիմա» / «Անջատել հիմա» կոճակը։')),
    section(h, 'Նախադիտում', h('p.help', {}, 'Պահպանեք սևագիրը և սեղմեք «Նախադիտել»։ Կայքը կբացվի նոր ներդիրում՝ սևագրի կարգավորումներով, նույնիսկ եթե ձևավորումն անջատված է։ Այն տեսանելի է միայն Ձեզ՝ որպես մուտք գործած ադմինիստրատորի. այցելուների համար ոչինչ չի փոխվում։')),
    section(h, 'Լռելյայն կարգավորումներ', h('p.help', {}, 'Վերադարձնում է բոլոր կարգավորումներն ու տեքստերը սկզբնական արժեքներին (միայն սևագրում)։ Ռեժիմը, ժամանակացույցը, ձայնագրություններն ու պատկերները պահպանվում են։'),
      h('button.btn.sm', { type: 'button', style: 'margin-top:10px', onclick: async () => {
        if (!(await confirm(kit, 'Վերականգնե՞լ լռելյայն կարգավորումները', 'Սևագրի կարգավորումներն ու տեքստերը կվերադառնան սկզբնական արժեքներին։ Կայքում ոչինչ չի փոխվի մինչև հրապարակելը։', 'Վերականգնել'))) return;
        try { ui.server = await kit.api('/christmas/reset', { method: 'POST' }); ui.draft = clone(ui.server.draft); ui.dirty = false; render(root, kit); flash(root, 'Լռելյայն կարգավորումները վերականգնված են սևագրում։'); } catch (e) { if (e.message !== 'auth') alert(e.message); }
      } }, 'Վերականգնել լռելյայն կարգավորումները')));
}

function visual(box, kit, errs) {
  const { h } = kit;
  const st = ui.server;
  const bgs = st.assets.filter((a) => a.kind === 'background'), decos = st.assets.filter((a) => a.kind === 'decoration');
  const bgSel = h('select', { onchange: (e) => set('visual.backgroundAssetId', e.target.value ? Number(e.target.value) : null) },
    h('option', { value: '' }, 'Առանց ֆոնային պատկերի (միայն գրադիենտ)'), bgs.map((a) => h('option', { value: a.id, selected: get('visual.backgroundAssetId') === a.id }, a.originalName || `Պատկեր #${a.id}`)));
  const decoBox = h('div.xa-checks', {}, decos.length ? decos.map((a) => h('label.xa-chk', {}, h('input', { type: 'checkbox', checked: get('visual.decorationAssetIds').includes(a.id), onchange: (e) => {
    const cur = new Set(get('visual.decorationAssetIds')); e.target.checked ? cur.add(a.id) : cur.delete(a.id);
    if (cur.size > 4) { e.target.checked = false; return; } set('visual.decorationAssetIds', [...cur]);
  } }), h('img', { src: a.url, alt: '', loading: 'lazy' }), h('span', {}, a.originalName || `#${a.id}`))) : h('p.help', {}, 'Դեկորատիվ պատկերներ դեռ չկան («Պատկերներ» բաժին)։'));
  box.append(
    section(h, 'Տեսողական էլեմենտներ', h('div.xa-tgs', {},
      toggle(h, 'visual.snow', 'Ձյան տեղում'), toggle(h, 'visual.lights', 'Լույսերի գիրլանդ վերնագրում'), toggle(h, 'visual.tree', 'Ամանորյա տոնածառ'),
      toggle(h, 'visual.festiveLogo', 'Տոնական լոգո'), toggle(h, 'visual.animations', 'Դեկորատիվ անիմացիաներ', 'Անջատելու դեպքում ձևավորումը մնում է, բայց շարժումները դադարում են։'), toggle(h, 'visual.countdown', 'Հետհաշվարկ')),
    h('div.frm', {}, field(h, errs, 'visual.snowIntensity', 'Ձյան խտություն', rangeInput(h, 'visual.snowIntensity', 0, 100, '%'), 'Բջջային սարքերում խտությունն ավտոմատ նվազեցվում է։'),
      field(h, errs, 'visual.countdownTarget', 'Հետհաշվարկի ավարտ (Երևանի ժամանակով)', dateInput(h, 'visual.countdownTarget'), 'Լռելյայն՝ 01.01.2027, 00:00։'))),
    section(h, 'Ինտերակտիվ հնարավորություններ', h('div.xa-tgs', {},
      toggle(h, 'interactive.gift', 'Բացվող նվեր'), toggle(h, 'interactive.treeLights', 'Տոնածառի ինտերակտիվ լույսեր'), toggle(h, 'interactive.confetti', 'Կոնֆետիի էֆեկտներ'),
      toggle(h, 'interactive.pointer', 'Մկնիկին արձագանքող դեկորներ (համակարգիչ)'), toggle(h, 'interactive.surprise', 'Տոնական անակնկալ', 'Աստղի սեղմում, բոլոր լույսերի վառում, հաղորդագրության հաջող ուղարկում։'))),
    section(h, 'Գործընկերներ', h('div.xa-tgs', {}, toggle(h, 'partners.enabled', 'Ցուցադրել շնորհակալական տողը գործընկերների կայքերով', 'Ցուցադրվում է ամանորյա հատվածի ներքևում։ Տեքստը խմբագրվում է «Տեքստեր» բաժնում։')),
      field(h, errs, 'partners.items', 'Կայքեր (մեկական տողում, առավելագույնը 12)', (() => { const ta = h('textarea', { rows: 6, spellcheck: 'false', oninput: (e) => set('partners.items', e.target.value.split(/\n+/).map((x) => x.trim()).filter(Boolean)) }); ta.value = get('partners.items').join('\n'); return ta; })(), 'Միայն կայքի հասցեն, օր.՝ homely.am։ Հղումները բացվում են նոր ներդիրում։')),
    section(h, 'Պատկերներ', h('div.frm', {}, field(h, errs, 'visual.backgroundAssetId', 'Ամանորյա ֆոն', bgSel),
      h('div.full', {}, h('label', {}, 'Դեկորատիվ պատկերներ (առավելագույնը 4)'), decoBox, errEl(h, errs, 'visual.decorationAssetIds')))));
}

function texts(box, kit, errs, root) {
  const { h } = kit;
  const rows = Object.entries(TEXT_FIELDS).filter(([k]) => !PROMO_TEXTS.includes(k));
  box.append(section(h, 'Տեքստեր և թարգմանություններ', h('p.help', {}, 'Կայքն ունի երկու լեզու՝ հայերեն (հիմնական) և անգլերեն։ Դատարկ անգլերեն դաշտի փոխարեն կցուցադրվի հայերեն տեքստը։'),
    textGrid(h, errs, rows), h('button.btn.sm', { type: 'button', style: 'margin-top:14px', onclick: () => {
      const d = ui.server.defaults.text; for (const l of ['hy', 'en']) for (const [k] of rows) ui.draft.text[l][k] = d[l][k];
      markDirty(); render(root, kit);
    } }, 'Վերականգնել լռելյայն տեքստերը')));
}
function textGrid(h, errs, rows) {
  return h('div.xa-tx', {}, h('div.xa-txh', {}, h('span'), h('b', {}, 'Հայերեն'), h('b', {}, 'English')),
    rows.map(([k, max]) => h('div.xa-txr', {}, h('span.xa-txl', {}, TEXT_LABELS[k]), ...['hy', 'en'].map((l) => {
      const long = max > 120, path = `text.${l}.${k}`;
      const count = h('small.xa-cnt', {}, `${(get(path) || '').length}/${max}`);
      const inp = h(long ? 'textarea' : 'input', { maxlength: max, lang: l, 'aria-label': `${TEXT_LABELS[k]} (${l === 'hy' ? 'հայերեն' : 'English'})`, oninput: (e) => { set(path, e.target.value); count.textContent = `${e.target.value.length}/${max}`; } });
      inp.value = get(path) || '';
      return h('div.xa-txc', {}, inp, count, errEl(h, errs, path));
    }))));
}

function promo(box, kit, errs) {
  const { h } = kit;
  const disc = h('input', { inputmode: 'numeric', maxlength: 2, value: get('promo.discount') ?? '', placeholder: 'օր.՝ 15', oninput: (e) => { const v = e.target.value.trim(); set('promo.discount', v === '' ? null : /^\d+$/.test(v) ? Number(v) : v); } });
  const url = h('input', { value: get('promo.ctaUrl'), placeholder: '#contact կամ https://…', maxlength: 500, oninput: (e) => set('promo.ctaUrl', e.target.value) });
  box.append(section(h, 'Ամանորյա ակցիա', h('div.xa-tgs', {}, toggle(h, 'promo.enabled', 'Ցուցադրել ակցիայի հայտարարությունը', 'Ցուցադրվում է գլխավոր էջի վերևում։ Կեղծ զեղչեր չեն ցուցադրվում. զեղչը երևում է միայն այստեղ նշելու դեպքում։')),
    h('div.frm', {}, field(h, errs, 'promo.discount', 'Զեղչ (%, ոչ պարտադիր)', disc), field(h, errs, 'promo.expiresAt', 'Առաջարկի ավարտ (Երևանի ժամանակով)', dateInput(h, 'promo.expiresAt'), 'Ավարտից հետո հայտարարությունն ավտոմատ անհետանում է։'),
      h('div.full', {}, field(h, errs, 'promo.ctaUrl', 'Կոճակի հղում', url, 'Թույլատրվում են https:// հղումներ, կայքի էջեր (/pioneer-card) և բաժիններ (#contact)։'))),
    textGrid(h, errs, Object.entries(TEXT_FIELDS).filter(([k]) => PROMO_TEXTS.includes(k)))));
}

// ---------- music (applies immediately) ------------------------------------------
function music(box, kit, errs, root) {
  const { h, api } = kit;
  const st = ui.server;
  const note = h('p.msg', { role: 'status' });
  const prog = h('progress.xa-prog', { max: 1, value: 0, hidden: true });
  const file = h('input', { type: 'file', accept: 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/webm,audio/wav,audio/flac,.mp3,.m4a,.ogg,.opus,.webm,.wav,.flac', multiple: true, class: 'xa-file', onchange: async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    for (const [i, f] of files.entries()) {
      prog.hidden = false; note.className = 'msg'; note.textContent = `Վերբեռնվում է (${i + 1}/${files.length})՝ ${f.name}`;
      try { await kit.upload('/christmas/tracks', f, (p) => { prog.value = p; }); }
      catch (x) { if (x.message === 'auth') return; note.className = 'msg err'; note.textContent = `${f.name}՝ ${x.message}`; prog.hidden = true; return; }
    }
    prog.hidden = true;
    ui.server = await api('/christmas'); render(root, kit); flash(root, 'Ձայնագրությունը վերբեռնված է։ Լրացրեք անվանումն ու լիցենզիան, ապա միացրեք այն։');
  } });
  box.append(
    section(h, 'Նվագարկիչի կարգավորումներ', h('div.xa-tgs', {},
      toggle(h, 'music.enabled', 'Ամանորյա երաժշտություն'), toggle(h, 'music.autoplay', 'Ավտոմատ նվագարկման փորձ', 'Եթե դիտարկիչն արգելում է, երաժշտությունը կմիանա այցելուի առաջին գործողությունից հետո։ Այն այցելուները, որոնք անջատել են երաժշտությունը, այն կրկին ավտոմատ չեն լսի։'),
      toggle(h, 'music.shuffle', 'Խառը հերթականություն')),
    h('div.frm', {}, field(h, errs, 'music.volume', 'Ձայնի լռելյայն ուժգնություն', rangeInput(h, 'music.volume', 0, 100, '%')), field(h, errs, 'music.crossfade', 'Սահուն անցում մեղեդիների միջև', rangeInput(h, 'music.crossfade', 0, 8, ' վ'))),
    actionBar(root, kit, errs)),
    section(h, 'Ձայնագրություններ',
      h('div.xa-lic', {}, h('b', {}, 'Լիցենզավորում'), h('p', {}, 'Վերբեռնեք միայն այն ձայնագրությունները, որոնց օգտագործման իրավունքն ունեք՝ հանրային սեփականություն (public domain), CC0 կամ գնված լիցենզիա։ Մեղեդին (օրինակ՝ «Jingle Bells»-ը) կարող է լինել հանրային սեփականություն, բայց կոնկրետ ձայնագրությունը՝ ոչ։ Ձայնագրությունը հնարավոր է միացնել միայն լիցենզիան նշելուց հետո։ Մանրամասները՝ docs/CHRISTMAS_MODE.md։')),
      h('div.xa-up', {}, h('label.btn.p.sm', {}, 'Վերբեռնել ձայնագրություն', file), h('span.help', {}, `MP3, M4A/AAC, OGG/Opus, WebM, WAV կամ FLAC, առավելագույնը ${st.limits.audioMb} ՄԲ։ Խորհուրդ է տրվում MP3 կամ M4A (128–192 կբ/վ)։`), prog), note,
      st.tracks.length ? h('div.xa-tracks', {}, st.tracks.map((t, i) => trackRow(kit, t, i, st.tracks, root))) : h('div.empty', {}, 'Ձայնագրություններ դեռ չկան։ Մինչև դրանք վերբեռնելը նվագարկիչը կայքում չի ցուցադրվում։'),
      h('p.help', {}, 'Ձայնագրությունների փոփոխությունները (վերբեռնում, միացում, հերթականություն, ջնջում) կիրառվում են անմիջապես՝ առանց հրապարակման։')));
}
function trackRow(kit, t, i, all, root) {
  const { h, api } = kit;
  const errs = {}, note = h('p.msg', { role: 'status' });
  const inp = (key, val, ph, max) => h('input', { value: val || '', placeholder: ph || '', maxlength: max });
  const f = { titleHy: inp('titleHy', t.titleHy, '', 120), titleEn: inp('titleEn', t.titleEn, 'Jingle Bells', 120), artist: inp('artist', t.artist, '', 120), license: inp('license', t.license, 'օր.՝ Public domain (US Government work)', 300), attribution: inp('attribution', t.attribution, 'օր.՝ United States Marine Band', 300), sourceUrl: inp('sourceUrl', t.sourceUrl, 'https://…', 500) };
  const en = h('input', { type: 'checkbox', role: 'switch', checked: t.enabled, id: 'xa-en' + t.id });
  const fl = (k, label, help) => { f[k].id = `xa-${k}-${t.id}`; return h('div', {}, h('label', { for: f[k].id }, label), f[k], help ? h('p.help', {}, help) : null, (errs[k] = h('div.err', { role: 'alert' }))); };
  const move = async (dir) => {
    const ids = all.map((x) => x.id); const j = i + dir; [ids[i], ids[j]] = [ids[j], ids[i]];
    try { ui.server = await api('/christmas/tracks/order', { method: 'PUT', body: { ids } }); render(root, kit); } catch (e) { if (e.message !== 'auth') { note.className = 'msg err'; note.textContent = e.message; } }
  };
  return h('article.xa-track' + (t.enabled ? '.on' : ''), {},
    h('div.xa-trh', {}, h('span.xa-num', {}, String(i + 1)), h('div.xa-trt', {}, h('b', {}, t.titleHy), h('span', {}, `${t.originalName || ''} · ${(t.sizeBytes / 1048576).toFixed(1)} ՄԲ`)),
      h('span.st.' + (t.enabled ? 'published' : 'draft'), {}, t.enabled ? 'Միացված' : 'Անջատված'),
      h('button.btn.sm', { type: 'button', disabled: i === 0, 'aria-label': 'Տեղափոխել վերև', onclick: () => move(-1) }, '↑'),
      h('button.btn.sm', { type: 'button', disabled: i === all.length - 1, 'aria-label': 'Տեղափոխել ներքև', onclick: () => move(1) }, '↓')),
    h('audio', { controls: true, preload: 'none', src: t.url, class: 'xa-audio' }),
    h('div.frm', {}, fl('titleHy', 'Անվանում (հայերեն)'), fl('titleEn', 'Անվանում (English)'), fl('artist', 'Կատարող'), fl('attribution', 'Հեղինակային նշում', 'Ցուցադրվում է նվագարկիչում։'),
      fl('license', 'Լիցենզիա (պարտադիր՝ միացնելու համար)', 'Չի ցուցադրվում այցելուներին։'), fl('sourceUrl', 'Աղբյուրի հղում')),
    h('div.xa-tract', {}, h('label.xa-tg.inline', { for: en.id }, en, h('span.xa-sw', { 'aria-hidden': 'true' }), h('span', {}, 'Միացված է կայքում')), (errs.enabled = h('div.err', { role: 'alert' })), h('span.sp'),
      h('button.btn.sm.p', { type: 'button', onclick: async () => {
        Object.values(errs).forEach((e) => e.classList.remove('on')); note.textContent = '';
        try {
          await api(`/christmas/tracks/${t.id}`, { method: 'PATCH', body: { ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), enabled: en.checked } });
          ui.server = await api('/christmas'); render(root, kit); flash(root, 'Ձայնագրությունը պահպանված է։');
        } catch (e) { if (e.message === 'auth') return; for (const [k, m] of Object.entries(e.fields || {})) if (errs[k]) { errs[k].textContent = m; errs[k].classList.add('on'); } note.className = 'msg err'; note.textContent = e.message; }
      } }, 'Պահպանել'),
      h('button.btn.sm.xa-del', { type: 'button', onclick: async () => {
        if (!(await confirm(kit, 'Ջնջե՞լ ձայնագրությունը', `«${t.titleHy}» ձայնագրությունը և դրա ֆայլը կհեռացվեն սերվերից։ Այս գործողությունը հնարավոր չէ հետարկել։`, 'Ջնջել', true))) return;
        try { ui.server = await api(`/christmas/tracks/${t.id}`, { method: 'DELETE' }); render(root, kit); flash(root, 'Ձայնագրությունը ջնջված է։'); } catch (e) { if (e.message !== 'auth') { note.className = 'msg err'; note.textContent = e.message; } }
      } }, 'Ջնջել')), note);
}

// ---------- images (applies immediately) -------------------------------------------
function assets(box, kit, errs, root) {
  const { h, api } = kit;
  const st = ui.server, note = h('p.msg', { role: 'status' });
  const uploader = (kind, label) => h('label.btn.sm', {}, label, h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/avif', class: 'xa-file', onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    note.className = 'msg'; note.textContent = `Վերբեռնվում է՝ ${f.name}`;
    try { await kit.upload(`/christmas/assets?kind=${kind}`, f); ui.server = await api('/christmas'); render(root, kit); flash(root, 'Պատկերը վերբեռնված է։ Ընտրեք այն «Ձևավորում» բաժնում և հրապարակեք։'); }
    catch (x) { if (x.message !== 'auth') { note.className = 'msg err'; note.textContent = `${f.name}՝ ${x.message}`; } }
  } }));
  const list = (kind) => {
    const items = st.assets.filter((a) => a.kind === kind);
    if (!items.length) return h('p.help', {}, 'Դեռ չկան։');
    return h('div.xa-assets', {}, items.map((a) => {
      const alt = h('input', { value: a.alt, maxlength: 200, placeholder: 'Նկարագրություն (alt)', 'aria-label': 'Այլընտրանքային տեքստ' });
      const inUse = [ui.server.draft, ui.server.published].some((s) => s.visual.backgroundAssetId === a.id || s.visual.decorationAssetIds.includes(a.id));
      return h('figure.xa-asset', {}, h('img', { src: a.url, alt: a.alt || '', loading: 'lazy' }), h('figcaption', {}, h('span', {}, `${a.originalName || '#' + a.id} · ${(a.sizeBytes / 1024).toFixed(0)} ԿԲ`), inUse ? h('span.st.published', {}, 'Օգտագործվում է') : null, alt,
        h('div.macts', {}, h('button.btn.sm', { type: 'button', onclick: async () => { try { await api(`/christmas/assets/${a.id}`, { method: 'PATCH', body: { alt: alt.value } }); note.className = 'msg'; note.textContent = 'Պահպանված է։'; } catch (e) { if (e.message !== 'auth') { note.className = 'msg err'; note.textContent = e.message; } } } }, 'Պահպանել'),
          h('button.btn.sm.xa-del', { type: 'button', onclick: async () => {
            if (!(await confirm(kit, 'Ջնջե՞լ պատկերը', 'Ֆայլը կհեռացվի սերվերից։ Այս գործողությունը հնարավոր չէ հետարկել։', 'Ջնջել', true))) return;
            try { ui.server = await api(`/christmas/assets/${a.id}`, { method: 'DELETE' }); render(root, kit); } catch (e) { if (e.message !== 'auth') { note.className = 'msg err'; note.textContent = e.message; } }
          } }, 'Ջնջել'))));
    }));
  };
  box.append(h('p.help', {}, `JPEG, PNG, WebP կամ AVIF, առավելագույնը ${st.limits.imageMb} ՄԲ։ Արագ բեռնման համար խորհուրդ է տրվում WebP կամ AVIF, ֆոնի համար՝ մինչև 2560 պիքսել լայնությամբ։ SVG ֆայլերն անվտանգության նկատառումներով չեն ընդունվում։`), note,
    section(h, 'Ամանորյա ֆոններ', uploader('background', 'Վերբեռնել ֆոն'), list('background')),
    section(h, 'Դեկորատիվ պատկերներ', h('p.help', {}, 'Թափանցիկ ֆոնով PNG/WebP պատկերներ (օր.՝ զարդեր), որոնք ցուցադրվում են գլխավոր էջի ամանորյա հատվածում։'), uploader('decoration', 'Վերբեռնել դեկոր'), list('decoration')));
}

async function audit(box, kit) {
  const { h, api, pager } = kit;
  try {
    const d = await api('/christmas/audit?' + new URLSearchParams({ page: ui.auditPage, pageSize: 30 }));
    if (!d.items.length) return box.append(h('div.empty', {}, 'Գրառումներ դեռ չկան։'));
    box.append(h('div.tbl', {}, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Ամսաթիվ'), h('th', {}, 'Ադմինիստրատոր'), h('th', {}, 'Գործողություն'), h('th', {}, 'Մանրամասներ'))),
      h('tbody', {}, d.items.map((r) => h('tr', {}, h('td', {}, when(r.createdAt)), h('td', {}, r.adminName), h('td', {}, AUDIT[r.action] || r.action),
        h('td', { style: 'white-space:normal;max-width:420px;color:var(--mut);font-size:13px' }, detail(r))))))),
    pager(box, d.total, d.pageSize, d.page, (p) => { ui.auditPage = p; box.replaceChildren(); audit(box, kit); }));
  } catch (e) { if (e.message !== 'auth') box.append(h('div.empty', {}, e.message)); }
}
function detail(r) {
  const d = r.details || {};
  if (r.action === 'mode.switch') return `${MODE_LABEL[d.from] || d.from} → ${MODE_LABEL[d.to] || d.to}`;
  if (d.changed) return d.changed.length ? `Փոփոխված՝ ${d.changed.join(', ')}` : '';
  if (d.title) return d.title;
  return Object.entries(d).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(',') : v}`).join(' · ');
}

function confirm(kit, title, text, okLabel, danger = false) {
  const { h, modal } = kit;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; close(); resolve(v); };
    const content = h('div', {}, h('p', { style: 'margin:0 0 18px;color:var(--mut)' }, text), h('div.macts', {},
      h('button.btn' + (danger ? '.xa-del' : '.p'), { type: 'button', onclick: () => finish(true) }, okLabel), h('button.btn', { type: 'button', onclick: () => finish(false) }, 'Չեղարկել')));
    const close = modal(title, content, { small: true });
    const obs = new MutationObserver(() => { if (!content.isConnected) { obs.disconnect(); if (!done) { done = true; resolve(false); } } });
    obs.observe(document.body, { childList: true });
  });
}
