// Christmas Mode text: admin-editable copy comes from the config (cfg.text.hy / cfg.text.en);
// interface labels (player, countdown units, dialogs) live here. The site language is <html lang>,
// set by src/main.js (hy default, en). Elements we insert carry data-no-i18n so main.js never rewrites them.
export const UI = {
  hy: {
    days: 'Օր', hours: 'Ժամ', minutes: 'Րոպե', seconds: 'Վայրկյան',
    countdownAria: (d, h, m) => `Մինչև Ամանոր մնացել է ${d} օր, ${h} ժամ և ${m} րոպե`,
    music: 'Ամանորյա երաժշտություն', play: 'Նվագարկել', pause: 'Դադարեցնել', next: 'Հաջորդ մեղեդին', prev: 'Նախորդ մեղեդին',
    mute: 'Անջատել ձայնը', unmute: 'Միացնել ձայնը', volume: 'Ձայնի ուժգնություն', expand: 'Ծավալել նվագարկիչը', collapse: 'Ծալել նվագարկիչը',
    tapToPlay: 'Սեղմեք՝ երաժշտությունը միացնելու համար', loading: 'Բեռնվում է…', failed: 'Չհաջողվեց նվագարկել',
    close: 'Փակել', star: 'Վառել տոնածառի աստղը', treeLabel: 'Լուսավոր ամանորյա տոնածառ',
    hintMouse: 'Սեղմեք տոնածառի վրա՝ լույսերը վառելու համար', hintTouch: 'Հպեք տոնածառին՝ լույսերը վառելու համար',
    giftDialog: 'Ամանորյա նվեր', preview: 'Նախադիտում', previewNote: 'Այս տեսքը տեսանելի է միայն Ձեզ',
    offerUntil: (d) => `Առաջարկը գործում է մինչև ${d}`, discount: 'զեղչ',
  },
  en: {
    days: 'Days', hours: 'Hours', minutes: 'Minutes', seconds: 'Seconds',
    countdownAria: (d, h, m) => `${d} days, ${h} hours and ${m} minutes until the New Year`,
    music: 'Holiday music', play: 'Play', pause: 'Pause', next: 'Next track', prev: 'Previous track',
    mute: 'Mute', unmute: 'Unmute', volume: 'Volume', expand: 'Expand player', collapse: 'Collapse player',
    tapToPlay: 'Tap to start the music', loading: 'Loading…', failed: 'Playback failed',
    close: 'Close', star: 'Light the star on the tree', treeLabel: 'Illuminated Christmas tree',
    hintMouse: 'Click the tree to light it up', hintTouch: 'Touch the tree to light it up',
    giftDialog: 'A New Year gift', preview: 'Preview', previewNote: 'Only you can see this',
    offerUntil: (d) => `Offer valid until ${d}`, discount: 'off',
  },
};

// Armenian month names in the genitive, spelled out (many browsers have no hy-AM locale data).
const MONTHS_HY = ['հունվարի', 'փետրվարի', 'մարտի', 'ապրիլի', 'մայիսի', 'հունիսի', 'հուլիսի', 'օգոստոսի', 'սեպտեմբերի', 'հոկտեմբերի', 'նոյեմբերի', 'դեկտեմբերի'];
const parts = new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'Asia/Yerevan' });
export function formatDay(iso, lang) {
  const p = Object.fromEntries(parts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  if (lang === 'en') return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Yerevan' }).format(new Date(iso));
  return `${Number(p.day)} ${MONTHS_HY[p.month - 1]} ${p.year} թ.`;
}

export const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'hy');

/** Text helper bound to one config. */
export function texts(cfg) {
  const t = (k) => { const l = lang(); return (cfg.text?.[l]?.[k]) || cfg.text?.hy?.[k] || ''; };
  const ui = (k) => UI[lang()][k];
  return { t, ui };
}

/** Calls fn() whenever <html lang> changes. Returns a stop function. */
export function onLangChange(fn) {
  const mo = new MutationObserver(() => fn(lang()));
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  return () => mo.disconnect();
}
