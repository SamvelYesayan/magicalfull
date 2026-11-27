// Christmas Mode: the single source of truth for the settings shape, defaults, validation and the
// "is it active right now?" rule. Used by the server (validation, public config) and the admin panel (form + defaults).
// Pure functions only: no DOM, no Node APIs.

export const LANGS = ['hy', 'en'];

// January 1, 2027 00:00 in Asia/Yerevan (UTC+4, no DST) = December 31, 2026 20:00 UTC.
export const DEFAULT_COUNTDOWN_TARGET = '2026-12-31T20:00:00.000Z';

// Every editable text, per language. Lengths are enforced by normalizeSettings().
export const TEXT_FIELDS = {
  badge: 60, headline: 140, subtitle: 400, ctaPrimary: 60, ctaSecondary: 60,
  countdownTitle: 80, countdownDone: 120,
  giftTeaser: 80, giftButton: 40, giftTitle: 80, giftMessage: 600, giftSignature: 80,
  promoTitle: 120, promoText: 400, promoCta: 40,
  footerGreeting: 80, partnersTitle: 120,
};

export const DEFAULT_TEXT = {
  hy: {
    badge: 'Ամանոր 2027',
    headline: 'Ամանորյա հրաշքները սկսվում են ՄԵՋԻՔԼ-ից',
    subtitle: 'Նոր տարի, նոր գաղափարներ, նոր թվային հնարավորություններ։ Ստեղծենք Ձեր բիզնեսի ապագան միասին։',
    ctaPrimary: 'Բացահայտել մեր ծառայությունները',
    ctaSecondary: 'Սկսել նոր նախագիծ',
    countdownTitle: 'Մինչև 2027 թվականը մնացել է',
    countdownDone: 'Շնորհավոր Ամանոր և Սուրբ Ծնունդ։',
    giftTeaser: 'Ձեզ համար նվեր ունենք',
    giftButton: 'Բացել նվերը',
    giftTitle: 'Շնորհավոր Ամանոր',
    giftMessage: 'Թող 2027 թվականը լինի նոր գաղափարների, մեծ հաջողությունների և անսահման հնարավորությունների տարի։',
    giftSignature: 'Սիրով՝ ՄԵՋԻՔԼ թիմ։',
    promoTitle: '',
    promoText: '',
    promoCta: 'Մանրամասն',
    footerGreeting: 'Խաղաղ և լուսավոր տոներ',
    partnersTitle: 'Շնորհակալ ենք 2026 թվականին մեզ վստահած գործընկերներին',
  },
  en: {
    badge: 'New Year 2027',
    headline: 'New Year magic begins at MAGICAL',
    subtitle: 'A new year, new ideas, new digital possibilities. Let’s build the future of your business together.',
    ctaPrimary: 'Explore our services',
    ctaSecondary: 'Start a new project',
    countdownTitle: 'Countdown to 2027',
    countdownDone: 'Happy New Year and Merry Christmas!',
    giftTeaser: 'We have a gift for you',
    giftButton: 'Open the gift',
    giftTitle: 'Happy New Year',
    giftMessage: 'May 2027 be a year of new ideas, great achievements and limitless possibilities.',
    giftSignature: 'With love, the MAGICAL team',
    promoTitle: '',
    promoText: '',
    promoCta: 'Learn more',
    footerGreeting: 'Peaceful and bright holidays',
    partnersTitle: 'Thank you to the partners who trusted us in 2026',
  },
};

export const DEFAULT_PARTNERS = ['france-formation.am', 'stratacapital.am', 'homely.am', 'semur.am', 'moagaming.com', 'christmas-market.am'];
const HOST = /^(?=.{4,100}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
/** 'https://www.Site.am/path' -> 'site.am'; null when it is not a plain public host name. */
export function partnerHost(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '');
  return HOST.test(s) ? s : null;
}

export function defaultSettings() {
  return {
    mode: 'off',                 // off | on (manual) | schedule
    scheduleStart: null,         // ISO-8601 UTC; used when mode = schedule
    scheduleEnd: null,
    visual: {
      snow: true, snowIntensity: 55, lights: true, tree: true, festiveLogo: true, animations: true,
      countdown: true, countdownTarget: DEFAULT_COUNTDOWN_TARGET,
      backgroundAssetId: null, decorationAssetIds: [],
    },
    interactive: { gift: true, treeLights: true, confetti: true, pointer: true, surprise: true },
    // Client websites thanked in the Christmas hero (domains only; links open the live sites).
    partners: { enabled: true, items: [...DEFAULT_PARTNERS] },
    music: { enabled: true, autoplay: true, volume: 20, shuffle: true, crossfade: 3 },
    promo: { enabled: false, ctaUrl: '', discount: null, expiresAt: null },
    text: JSON.parse(JSON.stringify(DEFAULT_TEXT)),
  };
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const cleanText = (v) => String(v ?? '').replace(CTRL, '').replace(/\r\n?/g, '\n').trim();

/** Absolute https URL, a site path (/...) or an in-page anchor (#...). Anything else (javascript:, data:, //host) is refused. */
export function safeUrl(v) {
  const s = cleanText(v);
  if (!s) return '';
  if (s.length > 500 || /\s/.test(s)) return null;
  if (/^#[A-Za-z][\w-]{0,60}$/.test(s)) return s;
  if (/^\/(?!\/)[^\\]*$/.test(s)) return s;
  try { const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}

function isoOrNull(v, key, errors, label) {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v);
  if (typeof v !== 'string' || Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) { errors[key] = `${label}՝ անվավեր ամսաթիվ։`; return null; }
  return d.toISOString();
}

const bool = (v, d) => (typeof v === 'boolean' ? v : d);
function intIn(v, d, min, max, key, errors, label) {
  if (v === undefined) return d;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < min || n > max) { errors[key] = `${label}՝ պետք է լինի ${min}-ից ${max} ամբողջ թիվ։`; return d; }
  return n;
}
const idOrNull = (v) => (Number.isInteger(v) && v > 0 && v < 2 ** 31 ? v : typeof v === 'string' && /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : null);

/**
 * Validates and normalises a full settings object. Unknown keys are dropped, missing keys take the defaults.
 * Returns { ok, value, errors } where errors maps "path" -> Armenian message.
 */
export function normalizeSettings(input) {
  const d = defaultSettings();
  const errors = {};
  const src = isObj(input) ? input : {};
  const out = defaultSettings();

  out.mode = ['off', 'on', 'schedule'].includes(src.mode) ? src.mode : (src.mode === undefined ? d.mode : (errors.mode = 'Անվավեր ռեժիմ։', d.mode));
  out.scheduleStart = isoOrNull(src.scheduleStart, 'scheduleStart', errors, 'Ակտիվացման ժամանակ');
  out.scheduleEnd = isoOrNull(src.scheduleEnd, 'scheduleEnd', errors, 'Ապաակտիվացման ժամանակ');
  if (out.mode === 'schedule' && !out.scheduleStart && !errors.scheduleStart) errors.scheduleStart = 'Ժամանակացույցով ռեժիմի համար նշեք ակտիվացման ժամանակը։';
  if (out.scheduleStart && out.scheduleEnd && out.scheduleEnd <= out.scheduleStart) errors.scheduleEnd = 'Ապաակտիվացումը պետք է լինի ակտիվացումից հետո։';

  const v = isObj(src.visual) ? src.visual : {};
  for (const k of ['snow', 'lights', 'tree', 'festiveLogo', 'animations', 'countdown']) out.visual[k] = bool(v[k], d.visual[k]);
  out.visual.snowIntensity = intIn(v.snowIntensity, d.visual.snowIntensity, 0, 100, 'visual.snowIntensity', errors, 'Ձյան խտություն');
  out.visual.countdownTarget = isoOrNull(v.countdownTarget === undefined ? d.visual.countdownTarget : v.countdownTarget, 'visual.countdownTarget', errors, 'Հետհաշվարկի ամսաթիվ') || d.visual.countdownTarget;
  out.visual.backgroundAssetId = idOrNull(v.backgroundAssetId);
  out.visual.decorationAssetIds = Array.isArray(v.decorationAssetIds) ? [...new Set(v.decorationAssetIds.map(idOrNull).filter(Boolean))].slice(0, 4) : [];

  const pa = isObj(src.partners) ? src.partners : {};
  out.partners.enabled = bool(pa.enabled, d.partners.enabled);
  if (Array.isArray(pa.items)) {
    const hosts = pa.items.map(partnerHost);
    if (hosts.some((x) => !x)) errors['partners.items'] = 'Նշեք կայքերի հասցեները՝ մեկական տողում (օր.՝ homely.am)։';
    if (pa.items.length > 12) errors['partners.items'] = 'Առավելագույնը 12 կայք։';
    out.partners.items = [...new Set(hosts.filter(Boolean))].slice(0, 12);
  }

  const it = isObj(src.interactive) ? src.interactive : {};
  for (const k of Object.keys(d.interactive)) out.interactive[k] = bool(it[k], d.interactive[k]);

  const m = isObj(src.music) ? src.music : {};
  for (const k of ['enabled', 'autoplay', 'shuffle']) out.music[k] = bool(m[k], d.music[k]);
  out.music.volume = intIn(m.volume, d.music.volume, 0, 100, 'music.volume', errors, 'Ձայնի ուժգնություն');
  out.music.crossfade = intIn(m.crossfade, d.music.crossfade, 0, 8, 'music.crossfade', errors, 'Անցման տևողություն');

  const p = isObj(src.promo) ? src.promo : {};
  out.promo.enabled = bool(p.enabled, d.promo.enabled);
  const url = safeUrl(p.ctaUrl);
  if (url === null) errors['promo.ctaUrl'] = 'Հղումը պետք է սկսվի https://, / կամ # նշանով։';
  out.promo.ctaUrl = url || '';
  out.promo.discount = p.discount === null || p.discount === undefined || p.discount === '' ? null : intIn(p.discount, null, 1, 90, 'promo.discount', errors, 'Զեղչ (%)');
  out.promo.expiresAt = isoOrNull(p.expiresAt, 'promo.expiresAt', errors, 'Առաջարկի ավարտ');

  const t = isObj(src.text) ? src.text : {};
  for (const lang of LANGS) {
    const tl = isObj(t[lang]) ? t[lang] : {};
    for (const [k, max] of Object.entries(TEXT_FIELDS)) {
      const val = tl[k] === undefined ? d.text[lang][k] : cleanText(tl[k]);
      if (val.length > max) errors[`text.${lang}.${k}`] = `Առավելագույնը ${max} նիշ։`;
      out.text[lang][k] = val.slice(0, max);
    }
  }
  if (out.promo.enabled && !out.text.hy.promoTitle) errors['text.hy.promoTitle'] = 'Ակցիան միացնելու համար լրացրեք վերնագիրը (հայերեն)։';
  return { ok: Object.keys(errors).length === 0, value: out, errors };
}

/** Is Christmas Mode on for visitors at `now`? */
export function isActive(s, now = Date.now()) {
  if (!s || s.mode === 'off') return false;
  if (s.mode === 'on') return true;
  if (s.mode !== 'schedule' || !s.scheduleStart) return false;
  const t = typeof now === 'number' ? now : new Date(now).getTime();
  return t >= Date.parse(s.scheduleStart) && (!s.scheduleEnd || t < Date.parse(s.scheduleEnd));
}

/** Short Armenian explanation of the current state (admin status card). */
export function statusLabel(s, now = Date.now()) {
  if (!s || s.mode === 'off') return 'Անջատված է';
  if (s.mode === 'on') return 'Միացված է ձեռքով';
  const start = Date.parse(s.scheduleStart || ''), end = s.scheduleEnd ? Date.parse(s.scheduleEnd) : Infinity;
  if (now < start) return 'Սպասում է ժամանակացույցով ակտիվացմանը';
  if (now >= end) return 'Ժամանակացույցով ավարտված է';
  return 'Ակտիվ է ժամանակացույցով';
}

/** Next moment the active state will flip by itself (schedule), or null. */
export function nextChange(s, now = Date.now()) {
  if (!s || s.mode !== 'schedule' || !s.scheduleStart) return null;
  const start = Date.parse(s.scheduleStart), end = s.scheduleEnd ? Date.parse(s.scheduleEnd) : null;
  if (now < start) return new Date(start).toISOString();
  if (end && now < end) return new Date(end).toISOString();
  return null;
}

// Audio and image uploads: allowed types, size limits and file signatures (magic bytes).
export const AUDIO_TYPES = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'm4a',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/webm': 'webm',
};
export const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
export const MEDIA_MIME = { mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' };

/** Detects the real format from the first bytes. Returns the extension or null. The declared Content-Type is not trusted. */
export function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  const a = (i) => buf[i], str = (s, e) => String.fromCharCode(...buf.subarray(s, e));
  if (str(0, 3) === 'ID3' || (a(0) === 0xff && (a(1) & 0xe0) === 0xe0 && (a(1) & 0x06) !== 0)) return 'mp3';
  if (str(0, 4) === 'OggS') return 'ogg';
  if (str(0, 4) === 'fLaC') return 'flac';
  if (str(0, 4) === 'RIFF' && str(8, 12) === 'WAVE') return 'wav';
  if (str(0, 4) === 'RIFF' && str(8, 12) === 'WEBP') return 'webp';
  if (a(0) === 0x1a && a(1) === 0x45 && a(2) === 0xdf && a(3) === 0xa3) return 'webm';
  if (str(4, 8) === 'ftyp') { const brand = str(8, 12); return /^avi[fs]$/.test(brand) ? 'avif' : 'm4a'; }
  if (a(0) === 0xff && a(1) === 0xd8 && a(2) === 0xff) return 'jpg';
  if (a(0) === 0x89 && str(1, 4) === 'PNG') return 'png';
  if (a(0) === 0xff && (a(1) & 0xf6) === 0xf0) return 'm4a'; // raw ADTS AAC
  return null;
}
export const AUDIO_EXT = new Set(['mp3', 'ogg', 'flac', 'wav', 'webm', 'm4a']);
export const IMAGE_EXT = new Set(['jpg', 'png', 'webp', 'avif']);
