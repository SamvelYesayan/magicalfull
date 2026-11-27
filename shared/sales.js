// Sales platform (portfolio, pricing, promotions, orders): constants, validation and the pricing engine.
// Shared by the server (authoritative: every price, discount and total an order stores is computed here on the
// server) and the browser (display only). Pure functions: no DOM, no Node APIs. All amounts are whole Armenian
// drams (integers). Messages are Armenian.

import { validatePhone, validateEmail } from './validation.js';

export const LANGS = ['hy', 'en'];
export const CURRENCY = 'AMD';

// ---------- labels -------------------------------------------------------------------------------------------
export const ORDER_STATUSES = ['new', 'accepted', 'discussion', 'offer_sent', 'confirmed', 'in_development', 'completed', 'cancelled'];
export const ORDER_STATUS_LABEL = {
  hy: { new: 'Նոր պատվեր', accepted: 'Ընդունված է', discussion: 'Քննարկման փուլում', offer_sent: 'Առաջարկն ուղարկված է', confirmed: 'Հաստատված է', in_development: 'Մշակման փուլում', completed: 'Ավարտված է', cancelled: 'Չեղարկված է' },
  en: { new: 'New order', accepted: 'Accepted', discussion: 'Under discussion', offer_sent: 'Offer sent', confirmed: 'Confirmed', in_development: 'In development', completed: 'Completed', cancelled: 'Cancelled' },
};
/** Statuses whose agreed price counts as confirmed sales value. */
export const CONFIRMED_STATUSES = ['confirmed', 'in_development', 'completed'];

export const OPTION_KINDS = ['one_time', 'installment', 'subscription', 'dev_maintenance', 'quote'];
export const OPTION_KIND_LABEL = {
  hy: { one_time: 'Միանվագ վճարում', installment: 'Ամսական վճարումներով', subscription: 'Ամսական բաժանորդագրություն', dev_maintenance: 'Մշակում + ամսական սպասարկում', quote: 'Անհատական առաջարկ' },
  en: { one_time: 'One-time payment', installment: 'Monthly payments', subscription: 'Monthly subscription', dev_maintenance: 'Development + monthly maintenance', quote: 'Custom quotation' },
};
export const PRICE_MODES = ['fixed', 'from', 'contract', 'hidden', 'quote'];
export const CONTACT_METHODS = ['phone', 'email', 'whatsapp', 'telegram', 'viber'];
export const CONTACT_LABEL = {
  hy: { phone: 'Հեռախոսազանգ', email: 'Էլ. փոստ', whatsapp: 'WhatsApp', telegram: 'Telegram', viber: 'Viber' },
  en: { phone: 'Phone call', email: 'Email', whatsapp: 'WhatsApp', telegram: 'Telegram', viber: 'Viber' },
};
export const ADMIN_ROLES = ['owner', 'manager', 'editor', 'sales'];
export const ROLE_LABEL = { owner: 'Սեփականատեր', manager: 'Մենեջեր', editor: 'Բովանդակության խմբագիր', sales: 'Վաճառքի մասնագետ' };
/** Which admin roles may use each area. `owner` can do everything (also the existing tabs). */
export const ROLE_AREAS = {
  portfolio: ['owner', 'manager', 'editor'],
  pricing: ['owner', 'manager', 'editor'],
  orders: ['owner', 'manager', 'sales'],
  analytics: ['owner', 'manager', 'sales'],
  team: ['owner'],
};
export const PROJECT_STATES = ['', 'completed', 'in_progress', 'maintained'];
export const PROJECT_STATE_LABEL = {
  hy: { completed: 'Ավարտված', in_progress: 'Ընթացքում', maintained: 'Սպասարկվում է' },
  en: { completed: 'Completed', in_progress: 'In progress', maintained: 'Maintained' },
};

// ---------- small helpers ------------------------------------------------------------------------------------
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
/** One line: NFC, control characters removed, whitespace collapsed. */
export const line = (v, max = 500) => str(v).normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 1);
/** Multi-line text: keeps \n, removes other control characters. */
export const text = (v, max = 10000) => str(v).normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, max + 1);
export const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function slugify(s) {
  return str(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
/** https URL (or a site-relative path when allowRelative). Returns '' for empty, null for invalid. */
export function safeHttpUrl(v, { allowRelative = false } = {}) {
  const s = line(v, 500);
  if (!s) return '';
  if (allowRelative && /^\/(?!\/)[^\s]*$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch { return null; }
}
const intOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);
const isoOrNull = (v) => { if (v === null || v === undefined || v === '') return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : NaN; };
const dateOrNull = (v) => { if (v === null || v === undefined || v === '') return null; return /^\d{4}-\d{2}-\d{2}$/.test(str(v)) && Number.isFinite(Date.parse(v + 'T00:00:00Z')) ? str(v) : NaN; };
export const pick = (i18n, lang, key) => (i18n?.[lang]?.[key]) || i18n?.hy?.[key] || '';
export const pickList = (i18n, lang, key) => (i18n?.[lang]?.[key]?.length ? i18n[lang][key] : i18n?.hy?.[key] || []);

/** Validates a {hy:{...}, en:{...}} translation object. spec: { field: { max, list?, required?, multiline? } } */
export function normI18n(src, spec, errors, prefix = 'i18n') {
  const out = {};
  for (const lang of LANGS) {
    const s = isObj(src?.[lang]) ? src[lang] : {};
    const o = {};
    for (const [k, f] of Object.entries(spec)) {
      if (f.list) {
        const arr = Array.isArray(s[k]) ? s[k] : typeof s[k] === 'string' ? s[k].split('\n') : [];
        const items = arr.map((x) => line(x, f.max)).filter(Boolean);
        if (items.length > (f.maxItems || 40)) errors[`${prefix}.${lang}.${k}`] = `Առավելագույնը ${f.maxItems || 40} տող։`;
        if (items.some((x) => [...x].length > f.max)) errors[`${prefix}.${lang}.${k}`] = `Յուրաքանչյուր տող՝ առավելագույնը ${f.max} նիշ։`;
        o[k] = items.slice(0, f.maxItems || 40);
      } else {
        const v = f.multiline ? text(s[k], f.max) : line(s[k], f.max);
        if ([...v].length > f.max) errors[`${prefix}.${lang}.${k}`] = `Առավելագույնը ${f.max} նիշ։`;
        o[k] = v.slice(0, f.max);
      }
      if (f.required && lang === 'hy' && (f.list ? !o[k].length : !o[k])) errors[`${prefix}.hy.${k}`] = 'Պարտադիր դաշտ (հայերեն)։';
    }
    out[lang] = o;
  }
  return out;
}

// ---------- money formatting ---------------------------------------------------------------------------------
export function fmtAmd(n, lang = 'hy') {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
  const s = Math.round(Number(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return lang === 'en' ? `${s} AMD` : `${s} ֏`;
}

// ---------- pricing engine -----------------------------------------------------------------------------------
/**
 * Amounts of one payment option before any discount.
 *   one_time:        price                       -> total = price
 *   installment:     initial + monthly x months  -> total = initial + monthly*months (an agreement with monthly payments, NOT a loan)
 *   subscription:    monthly (per month; months = minimum term if set) -> total = monthly*months when months is set
 *   dev_maintenance: price (development) + maintenance per month     -> total = price (maintenance is recurring)
 *   quote:           no amounts (custom quotation)
 */
export function baseAmounts(o) {
  const n = (v) => (v === null || v === undefined ? null : Number(v));
  const a = { kind: o.kind, months: n(o.months), price: n(o.price), initial: n(o.initial) || 0, monthly: n(o.monthly), maintenance: n(o.maintenance) };
  return withTotal(a);
}
function withTotal(a) {
  let total = null, recurring = null;
  if (a.kind === 'one_time') total = a.price;
  else if (a.kind === 'installment') total = a.monthly == null || !a.months ? null : (a.initial || 0) + a.monthly * a.months;
  else if (a.kind === 'subscription') { recurring = a.monthly; total = a.monthly != null && a.months ? a.monthly * a.months : null; }
  else if (a.kind === 'dev_maintenance') { total = a.price; recurring = a.maintenance; }
  return { ...a, total, recurring };
}

/** Applies ONE promotion to an option's amounts. Never below zero. Returns new amounts. */
export function applyPromotion(a, promo) {
  if (!promo || a.kind === 'quote') return a;
  const out = { ...a };
  if (promo.type === 'percent') {
    const f = (v) => (v == null ? v : Math.max(0, Math.round((v * (100 - promo.value)) / 100)));
    out.price = f(a.price); out.initial = f(a.initial); out.monthly = f(a.monthly); out.maintenance = f(a.maintenance);
  } else {
    const F = Math.max(0, Math.round(promo.value));
    if (a.kind === 'one_time' || a.kind === 'dev_maintenance') out.price = Math.max(0, (a.price || 0) - F);
    else if (a.kind === 'subscription') out.monthly = Math.max(0, (a.monthly || 0) - F); // per month
    else if (a.kind === 'installment') {
      // the fixed amount comes off the initial payment first; the rest is spread evenly over the monthly payments
      const fromInitial = Math.min(a.initial || 0, F);
      out.initial = (a.initial || 0) - fromInitial;
      const rest = F - fromInitial;
      if (rest > 0 && a.months) out.monthly = Math.max(0, (a.monthly || 0) - Math.round(rest / a.months));
    }
  }
  return withTotal(out);
}

/** The amount used to compare savings and to show "-X%": total, or the monthly amount for open-ended subscriptions. */
const basis = (a) => (a.total != null ? a.total : a.recurring != null ? a.recurring : a.price != null ? a.price : a.monthly);

/** Is the promotion running at `now` (ms), independent of the item it would apply to? */
export function promotionLive(p, now, { christmasActive = false } = {}) {
  if (!p.active) return false;
  if (p.startsAt && Date.parse(p.startsAt) > now) return false;
  if (p.endsAt && Date.parse(p.endsAt) <= now) return false;
  if (p.maxUses != null && p.uses >= p.maxUses) return false;
  if (p.christmas && p.christmasBehavior === 'require_mode' && !christmasActive) return false;
  return true;
}
export function promotionStatus(p, now = Date.now(), ctx = {}) {
  if (!p.active) return p.endsAt && Date.parse(p.endsAt) <= now ? 'expired' : 'disabled';
  if (p.endsAt && Date.parse(p.endsAt) <= now) return 'expired';
  if (p.startsAt && Date.parse(p.startsAt) > now) return 'scheduled';
  if (p.maxUses != null && p.uses >= p.maxUses) return 'exhausted';
  if (p.christmas && p.christmasBehavior === 'require_mode' && !ctx.christmasActive) return 'waiting_christmas';
  return 'active';
}
export const PROMO_STATUS_LABEL = { active: 'Ակտիվ', scheduled: 'Պլանավորված', expired: 'Ավարտված', disabled: 'Անջատված', exhausted: 'Սպառված', waiting_christmas: 'Սպասում է Ամանորյա ռեժիմին' };

/** Does the promotion's scope cover this service + option? */
export function promotionApplies(p, service, option) {
  if (option.kind === 'quote') return false;
  if (['contract', 'hidden', 'quote'].includes(service.priceMode)) return false;
  if (p.optionKinds?.length && !p.optionKinds.includes(option.kind)) return false;
  if (p.scope === 'site') return true;
  if (p.scope === 'category') return (p.categoryIds || []).includes(service.categoryId);
  if (p.scope === 'service') return (p.serviceIds || []).includes(service.id);
  return false;
}

/**
 * Deterministic discount rule (no stacking, so a price can never be discounted twice):
 * among the promotions that are live and cover this item (code-only promotions only with their valid code),
 * the one with the highest priority wins; equal priority -> the larger saving for the customer; then the lower id.
 */
export function priceOption(service, option, promotions, { now = Date.now(), christmasActive = false, codePromotionIds = [] } = {}) {
  const base = baseAmounts(option);
  let best = null;
  for (const p of promotions) {
    if (p.codeRequired && !codePromotionIds.includes(p.id)) continue;
    if (!promotionLive(p, now, { christmasActive }) || !promotionApplies(p, service, option)) continue;
    const after = applyPromotion(base, p);
    const saving = (basis(base) ?? 0) - (basis(after) ?? 0);
    if (saving <= 0) continue;
    const better = !best || p.priority > best.p.priority || (p.priority === best.p.priority && (saving > best.saving || (saving === best.saving && p.id < best.p.id)));
    if (better) best = { p, after, saving };
  }
  const final = best ? best.after : base;
  const b0 = basis(base);
  const saving = best ? best.saving : 0;
  return {
    original: base, final, saving,
    percent: best && b0 ? Math.round((saving * 100) / b0) : 0,
    promotion: best ? { id: best.p.id, type: best.p.type, value: best.p.value, endsAt: best.p.endsAt || null, countdown: !!best.p.showCountdown, christmas: !!best.p.christmas, codeRequired: !!best.p.codeRequired, i18n: best.p.i18n } : null,
  };
}

// ---------- admin validation ---------------------------------------------------------------------------------
const V = (errors) => Object.keys(errors).length === 0;

export const PROJECT_TEXT = {
  name: { max: 120, required: true }, client: { max: 120 }, short: { max: 300 }, description: { max: 8000, multiline: true },
  services: { max: 80, list: true, maxItems: 20 }, seoTitle: { max: 70 }, seoDescription: { max: 170 },
};
export function normalizeProject(b) {
  const errors = {};
  const out = {};
  out.slug = line(b.slug, 80).toLowerCase();
  if (!SLUG_RE.test(out.slug)) errors.slug = 'Միայն լատինատառ փոքրատառեր, թվեր և գծիկ (օր.՝ homely)։';
  out.categoryId = intOrNull(b.categoryId);
  if (Number.isNaN(out.categoryId)) errors.categoryId = 'Անվավեր կատեգորիա։';
  out.i18n = normI18n(b.i18n, PROJECT_TEXT, errors);
  out.technologies = (Array.isArray(b.technologies) ? b.technologies : str(b.technologies).split(/[,\n]/)).map((x) => line(x, 40)).filter(Boolean).slice(0, 30);
  out.liveUrl = safeHttpUrl(b.liveUrl); if (out.liveUrl === null) errors.liveUrl = 'Հղումը պետք է սկսվի https://-ով։';
  out.appStoreUrl = safeHttpUrl(b.appStoreUrl); if (out.appStoreUrl === null) errors.appStoreUrl = 'Անվավեր հղում։';
  out.playStoreUrl = safeHttpUrl(b.playStoreUrl); if (out.playStoreUrl === null) errors.playStoreUrl = 'Անվավեր հղում։';
  out.completedOn = dateOrNull(b.completedOn); if (Number.isNaN(out.completedOn)) errors.completedOn = 'Ամսաթիվը՝ ՏՏՏՏ-ԱԱ-ՕՕ։';
  out.projectState = PROJECT_STATES.includes(b.projectState || '') ? b.projectState || '' : (errors.projectState = 'Անվավեր կարգավիճակ։', '');
  out.featured = b.featured === true; out.showOnHome = b.showOnHome === true;
  return { ok: V(errors), value: out, errors };
}

export const CATEGORY_TEXT = { name: { max: 80, required: true }, description: { max: 400 } };
export function normalizeCategory(b) {
  const errors = {};
  const slug = line(b.slug, 60).toLowerCase();
  if (!SLUG_RE.test(slug)) errors.slug = 'Միայն լատինատառ փոքրատառեր, թվեր և գծիկ։';
  const i18n = normI18n(b.i18n, CATEGORY_TEXT, errors);
  return { ok: V(errors), value: { slug, i18n, active: b.active !== false }, errors };
}

export const SERVICE_TEXT = {
  name: { max: 120, required: true }, short: { max: 300 }, description: { max: 6000, multiline: true },
  features: { max: 160, list: true, maxItems: 30 }, free: { max: 160, list: true, maxItems: 15 },
  maintenance: { max: 400 }, devDuration: { max: 80 }, contractNote: { max: 400 }, badge: { max: 40 }, promoBadge: { max: 40 },
  seoTitle: { max: 70 }, seoDescription: { max: 170 },
};
export function normalizeService(b) {
  const errors = {};
  const out = {};
  out.slug = line(b.slug, 80).toLowerCase();
  if (!SLUG_RE.test(out.slug)) errors.slug = 'Միայն լատինատառ փոքրատառեր, թվեր և գծիկ։';
  out.categoryId = intOrNull(b.categoryId);
  if (!Number.isInteger(out.categoryId)) errors.categoryId = 'Ընտրեք կատեգորիա։';
  out.kind = ['service', 'package'].includes(b.kind) ? b.kind : 'service';
  out.priceMode = PRICE_MODES.includes(b.priceMode) ? b.priceMode : 'fixed';
  out.i18n = normI18n(b.i18n, SERVICE_TEXT, errors);
  for (const k of ['featured', 'popular', 'showOnHome', 'isAddon', 'inComparison', 'allowQuote']) out[k] = b[k] === true;
  out.compare = {};
  if (isObj(b.compare)) for (const [k, v] of Object.entries(b.compare)) {
    if (!/^[a-z0-9_-]{1,40}$/.test(k)) continue;
    if (v === true || v === false) out.compare[k] = v;
    else if (isObj(v)) out.compare[k] = { hy: line(v.hy, 80), en: line(v.en, 80) };
  }
  out.addonIds = (Array.isArray(b.addonIds) ? b.addonIds : []).map(Number).filter(Number.isInteger).slice(0, 30);
  return { ok: V(errors), value: out, errors };
}

const MAX_AMOUNT = 1_000_000_000;
export function normalizeOption(b) {
  const errors = {};
  const out = { kind: OPTION_KINDS.includes(b.kind) ? b.kind : null };
  if (!out.kind) errors.kind = 'Ընտրեք վճարման տեսակը։';
  for (const k of ['price', 'initial', 'monthly', 'maintenance', 'months']) {
    const v = intOrNull(b[k]);
    if (Number.isNaN(v) || (v != null && (v < 0 || v > (k === 'months' ? 120 : MAX_AMOUNT)))) errors[k] = k === 'months' ? 'Ամիսների քանակը՝ 1-ից 120։' : 'Մուտքագրեք ամբողջ թիվ (դրամ)։';
    out[k] = Number.isNaN(v) ? null : v;
  }
  if (out.months === 0) errors.months = 'Ամիսների քանակը՝ 1-ից 120։';
  if (out.kind === 'one_time' && out.price == null) errors.price = 'Նշեք գինը։';
  if (out.kind === 'installment') { if (out.monthly == null) errors.monthly = 'Նշեք ամսական վճարը։'; if (!out.months) errors.months = 'Նշեք պայմանագրի տևողությունը (ամիս)։'; }
  if (out.kind === 'subscription' && out.monthly == null) errors.monthly = 'Նշեք ամսական վճարը։';
  if (out.kind === 'dev_maintenance') { if (out.price == null) errors.price = 'Նշեք մշակման արժեքը։'; if (out.maintenance == null) errors.maintenance = 'Նշեք ամսական սպասարկման վճարը։'; }
  if (out.kind === 'quote') Object.assign(out, { price: null, initial: null, monthly: null, maintenance: null, months: null });
  out.isFrom = b.isFrom === true;
  out.isDefault = b.isDefault === true;
  out.active = b.active !== false;
  const errs2 = {};
  out.i18n = normI18n(b.i18n, { label: { max: 80 }, note: { max: 400 } }, errs2);
  Object.assign(errors, errs2);
  return { ok: V(errors), value: out, errors };
}

export const PROMO_TEXT = { name: { max: 120, required: true }, description: { max: 400 }, badge: { max: 40 } };
export function normalizePromotion(b) {
  const errors = {};
  const out = {};
  out.i18n = normI18n(b.i18n, PROMO_TEXT, errors);
  out.type = ['percent', 'fixed'].includes(b.type) ? b.type : (errors.type = 'Ընտրեք զեղչի տեսակը։', 'percent');
  out.value = intOrNull(b.value);
  if (!Number.isInteger(out.value) || out.value <= 0 || (out.type === 'percent' && out.value > 90) || out.value > MAX_AMOUNT) errors.value = out.type === 'percent' ? 'Տոկոսը՝ 1-ից 90։' : 'Մուտքագրեք դրական գումար (դրամ)։';
  out.scope = ['site', 'category', 'service'].includes(b.scope) ? b.scope : (errors.scope = 'Ընտրեք կիրառման շրջանակը։', 'site');
  out.categoryIds = (Array.isArray(b.categoryIds) ? b.categoryIds : []).map(Number).filter(Number.isInteger).slice(0, 50);
  out.serviceIds = (Array.isArray(b.serviceIds) ? b.serviceIds : []).map(Number).filter(Number.isInteger).slice(0, 200);
  if (out.scope === 'category' && !out.categoryIds.length) errors.categoryIds = 'Ընտրեք առնվազն մեկ կատեգորիա։';
  if (out.scope === 'service' && !out.serviceIds.length) errors.serviceIds = 'Ընտրեք առնվազն մեկ ծառայություն կամ փաթեթ։';
  out.optionKinds = (Array.isArray(b.optionKinds) ? b.optionKinds : []).filter((k) => OPTION_KINDS.includes(k) && k !== 'quote');
  out.startsAt = isoOrNull(b.startsAt); if (Number.isNaN(out.startsAt)) errors.startsAt = 'Անվավեր ամսաթիվ։';
  out.endsAt = isoOrNull(b.endsAt); if (Number.isNaN(out.endsAt)) errors.endsAt = 'Անվավեր ամսաթիվ։';
  if (out.startsAt && out.endsAt && Date.parse(out.endsAt) <= Date.parse(out.startsAt)) errors.endsAt = 'Ավարտը պետք է լինի մեկնարկից հետո։';
  out.showCountdown = b.showCountdown === true;
  if (out.showCountdown && !out.endsAt) errors.showCountdown = 'Հետհաշվարկը հնարավոր է միայն ավարտի ամսաթվի դեպքում։';
  out.active = b.active === true;
  out.christmas = b.christmas === true;
  out.christmasBehavior = ['require_mode', 'independent'].includes(b.christmasBehavior) ? b.christmasBehavior : 'require_mode';
  out.priority = intOrNull(b.priority) ?? 0;
  if (!Number.isInteger(out.priority) || out.priority < -100 || out.priority > 100) errors.priority = 'Առաջնահերթությունը՝ -100-ից 100։';
  out.codeRequired = b.codeRequired === true;
  out.maxUses = intOrNull(b.maxUses);
  if (Number.isNaN(out.maxUses) || (out.maxUses != null && out.maxUses < 1)) errors.maxUses = 'Դրական ամբողջ թիվ կամ դատարկ։';
  out.showOnHome = b.showOnHome === true;
  return { ok: V(errors), value: out, errors };
}
export const normalizeCode = (v) => line(v, 40).toUpperCase().replace(/\s+/g, '');
export const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,39}$/;

// ---------- public order input -------------------------------------------------------------------------------
export const ORDER_LIMITS = { attachments: 5, attachmentMb: 10 };
export function normalizeOrderInput(b) {
  const errors = {};
  const out = {};
  const items = Array.isArray(b.items) ? b.items.slice(0, 1) : [];
  if (!items.length) errors.items = 'Ընտրեք ծառայությունը կամ փաթեթը։';
  out.items = items.map((x) => ({ serviceId: Number(x?.serviceId), optionId: x?.optionId == null ? null : Number(x.optionId) }));
  out.addons = (Array.isArray(b.addons) ? b.addons : []).slice(0, 10).map((x) => ({ serviceId: Number(x?.serviceId), optionId: x?.optionId == null ? null : Number(x.optionId) }));
  if ([...out.items, ...out.addons].some((x) => !Number.isInteger(x.serviceId) || (x.optionId != null && !Number.isInteger(x.optionId)))) errors.items = 'Անվավեր ընտրություն։';
  const c = isObj(b.customer) ? b.customer : {};
  out.firstName = line(c.firstName, 60); out.lastName = line(c.lastName, 60);
  if ([...out.firstName].length < 2) errors.firstName = 'Մուտքագրեք անունը։';
  if ([...out.lastName].length < 2) errors.lastName = 'Մուտքագրեք ազգանունը։';
  const ph = validatePhone(c.phone); if (ph.error) errors.phone = ph.error; else out.phone = ph.value;
  const em = validateEmail(c.email); if (em.error) errors.email = em.error; else out.email = em.value;
  out.contactMethod = CONTACT_METHODS.includes(c.contactMethod) ? c.contactMethod : 'phone';
  const p = isObj(b.project) ? b.project : {};
  out.businessName = line(p.businessName, 120);
  out.businessActivity = line(p.businessActivity, 200);
  out.description = text(p.description, 4000);
  out.existingWebsite = line(p.existingWebsite, 300);
  out.preferredDate = dateOrNull(p.preferredDate);
  out.requirements = text(p.requirements, 3000);
  if (!out.businessName) errors.businessName = 'Մուտքագրեք բիզնեսի անվանումը։';
  if ([...out.description].length > 4000) errors.description = 'Առավելագույնը 4000 նիշ։';
  if ([...out.requirements].length > 3000) errors.requirements = 'Առավելագույնը 3000 նիշ։';
  if (Number.isNaN(out.preferredDate)) errors.preferredDate = 'Անվավեր ամսաթիվ։';
  const links = ((out.description + ' ' + out.requirements).match(/https?:\/\//gi) || []).length;
  if (links > 5) errors.description = 'Չափազանց շատ հղումներ։';
  out.promoCode = normalizeCode(b.promoCode);
  if (out.promoCode && !CODE_RE.test(out.promoCode)) errors.promoCode = 'Անվավեր պրոմոկոդ։';
  out.lang = b.lang === 'en' ? 'en' : 'hy';
  if (b.acceptTerms !== true) errors.acceptTerms = 'Անհրաժեշտ է ընդունել պայմանները և գաղտնիության քաղաքականությունը։';
  return { ok: V(errors), value: out, errors };
}

/** Order number: MG- + 6 characters without look-alikes (0/O, 1/I/L). */
export const ORDER_NO_RE = /^MG-[2-9A-HJKMNP-Z]{6}$/;
export function newOrderNo(randomBytes) {
  const A = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const b = randomBytes(6);
  let s = 'MG-';
  for (let i = 0; i < 6; i++) s += A[b[i] % A.length];
  return s;
}
