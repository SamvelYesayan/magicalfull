import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.js';
import { normalizeSettings, isActive, defaultSettings, sniff, DEFAULT_COUNTDOWN_TARGET } from '../shared/christmas.js';

const iso = (ms) => new Date(Date.now() + ms).toISOString();
async function boot() {
  const dir = mkdtempSync(join(tmpdir(), 'mg-xmas-'));
  const s = await start({ christmasUploadDir: dir });
  await s.q("TRUNCATE christmas_tracks, christmas_assets, christmas_audit_log RESTART IDENTITY");
  await s.q("UPDATE christmas_settings SET draft = '{}', published = '{}', version = 1, published_at = NULL");
  const a = await s.login();
  const adm = (path, opts = {}) => s.api('/api/admin/christmas' + path, { cookie: a.cookie, csrf: a.csrf, ...opts });
  const upload = (path, buf, type, name = 'track.mp3') => fetch(s.base + '/api/admin/christmas' + path, { method: 'POST', headers: { Cookie: a.cookie, 'X-CSRF-Token': a.csrf, 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) }, body: buf })
    .then(async (r) => ({ status: r.status, data: await r.json() }));
  return { s, a, adm, upload, dir };
}
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, 0, 10]), Buffer.alloc(4000, 0x55)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);

test('shared: defaults, countdown target (Jan 1 2027 00:00 Asia/Yerevan) and schedule rule', () => {
  const d = defaultSettings();
  assert.equal(d.mode, 'off'); assert.equal(d.music.volume, 20);
  assert.equal(DEFAULT_COUNTDOWN_TARGET, '2026-12-31T20:00:00.000Z');
  assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Yerevan', dateStyle: 'short', timeStyle: 'short' }).format(new Date(DEFAULT_COUNTDOWN_TARGET)), '01/01/2027, 00:00');
  assert.equal(d.text.hy.headline, 'Ամանորյա հրաշքները սկսվում են ՄԵՋԻՔԼ-ից');
  const sch = { ...d, mode: 'schedule', scheduleStart: iso(-1000), scheduleEnd: iso(60_000) };
  assert.equal(isActive(sch), true);
  assert.equal(isActive({ ...sch, scheduleStart: iso(5000) }), false);
  assert.equal(isActive({ ...sch, scheduleEnd: iso(-10) , scheduleStart: iso(-5000) }), false);
  assert.equal(isActive({ ...d, mode: 'on' }), true);
  const bad = normalizeSettings({ mode: 'schedule', scheduleStart: iso(1000), scheduleEnd: iso(0), visual: { snowIntensity: 500 }, promo: { ctaUrl: 'javascript:alert(1)' } });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['promo.ctaUrl', 'scheduleEnd', 'visual.snowIntensity']);
  assert.equal(normalizeSettings({ text: { hy: { headline: 'x'.repeat(141) } } }).ok, false);
  assert.equal(sniff(MP3), 'mp3'); assert.equal(sniff(PNG), 'png'); assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
});

test('public config: off by default, minimal payload, no admin data', async () => {
  const { s } = await boot();
  const r = await s.api('/api/christmas/config');
  assert.equal(r.status, 200);
  assert.equal(r.data.active, false);
  assert.deepEqual(Object.keys(r.data).sort(), ['active', 'nextChange', 'preview', 'serverTime', 'version']);
  assert.match(r.headers.get('cache-control'), /no-cache/);
  await s.close();
});

test('admin endpoints require a session and CSRF', async () => {
  const { s, a } = await boot();
  assert.equal((await s.api('/api/admin/christmas')).status, 401);
  for (const [m, p] of [['PUT', '/draft'], ['POST', '/publish'], ['POST', '/reset'], ['POST', '/mode'], ['POST', '/tracks'], ['PATCH', '/tracks/1'], ['DELETE', '/tracks/1'], ['PUT', '/tracks/order'], ['POST', '/assets?kind=background'], ['DELETE', '/assets/1']])
    assert.equal((await s.api('/api/admin/christmas' + p, { method: m, body: {} })).status, 401, `${m} ${p}`);
  assert.equal((await s.api('/api/admin/christmas/mode', { method: 'POST', body: { mode: 'on' }, cookie: a.cookie })).status, 403, 'CSRF token is required');
  assert.equal((await s.api('/api/admin/christmas/mode', { method: 'POST', body: { mode: 'on' }, cookie: a.cookie, csrf: a.csrf, headers: { Origin: 'https://evil.example' } })).status, 403, 'foreign Origin is refused');
  assert.equal((await s.api('/api/christmas/config')).data.active, false);
  await s.close();
});

test('draft → preview → publish; main switch; restore defaults; audit log', async () => {
  const { s, a, adm } = await boot();
  const st = (await adm('')).data;
  assert.equal(st.status.active, false); assert.equal(st.hasUnpublished, false);
  const bad = await adm('/draft', { method: 'PUT', body: { settings: { ...st.draft, visual: { ...st.draft.visual, snowIntensity: 101 }, promo: { ...st.draft.promo, ctaUrl: 'javascript:x' } } } });
  assert.equal(bad.status, 422); assert.ok(bad.data.error.fields['visual.snowIntensity']); assert.ok(bad.data.error.fields['promo.ctaUrl']);

  const draft = { ...st.draft, mode: 'on', visual: { ...st.draft.visual, snowIntensity: 30 }, text: { ...st.draft.text, en: { ...st.draft.text.en, headline: 'Draft headline' } } };
  const saved = await adm('/draft', { method: 'PUT', body: { settings: draft } });
  assert.equal(saved.status, 200); assert.equal(saved.data.hasUnpublished, true);
  assert.equal((await s.api('/api/christmas/config')).data.active, false, 'drafts never reach visitors');

  const pv = await s.api('/api/christmas/config?preview=1', { cookie: a.cookie });
  assert.equal(pv.data.active, true); assert.equal(pv.data.preview, true); assert.equal(pv.data.text.en.headline, 'Draft headline');
  assert.match(pv.headers.get('cache-control'), /no-store/);
  assert.equal((await s.api('/api/christmas/config?preview=1')).data.active, false, 'preview needs an admin session');

  assert.equal((await adm('/publish', { method: 'POST' })).status, 200);
  const pub = (await s.api('/api/christmas/config')).data;
  assert.equal(pub.active, true); assert.equal(pub.visual.snowIntensity, 30);
  assert.equal(pub.text.hy.headline, 'Ամանորյա հրաշքները սկսվում են ՄԵՋԻՔԼ-ից');
  assert.equal(pub.text.hy.countdownDone, 'Շնորհավոր Ամանոր և Սուրբ Ծնունդ։');
  assert.equal(pub.visual.countdownTarget, '2026-12-31T20:00:00.000Z');
  for (const k of ['mode', 'scheduleStart', 'scheduleEnd', 'updatedBy', 'draft', 'published']) assert.ok(!(k in pub), k);
  assert.equal(pub.promo, null); assert.ok(!('promoTitle' in pub.text.hy));
  assert.equal(pub.music.enabled, false, 'no tracks yet: player stays hidden');
  assert.deepEqual(pub.partners, ['france-formation.am', 'stratacapital.am', 'homely.am', 'semur.am', 'moagaming.com', 'christmas-market.am']);
  assert.equal(pub.text.hy.partnersTitle, 'Շնորհակալ ենք 2026 թվականին մեզ վստահած գործընկերներին');
  const badHosts = await adm('/draft', { method: 'PUT', body: { settings: { ...draft, partners: { enabled: true, items: ['homely.am', 'javascript:alert(1)'] } } } });
  assert.equal(badHosts.status, 422); assert.ok(badHosts.data.error.fields['partners.items']);

  const off = await adm('/mode', { method: 'POST', body: { mode: 'off' } });
  assert.equal(off.data.status.active, false); assert.equal(off.data.draft.mode, 'off');
  assert.equal((await s.api('/api/christmas/config')).data.active, false, 'switching off is immediate');
  assert.equal((await adm('/mode', { method: 'POST', body: { mode: 'maybe' } })).status, 422);

  const reset = await adm('/reset', { method: 'POST' });
  assert.equal(reset.data.draft.visual.snowIntensity, 55); assert.equal(reset.data.draft.text.en.headline, 'New Year magic begins at MAGICAL');

  const log = (await adm('/audit')).data;
  assert.deepEqual(log.items.map((x) => x.action).reverse(), ['draft.save', 'publish', 'mode.switch', 'draft.reset_defaults']);
  assert.equal(log.items[0].adminName, 'magical');
  await s.close();
});

test('scheduled activation and deactivation', async () => {
  const { s, adm } = await boot();
  const base = (await adm('')).data.draft;
  const put = async (extra) => { const r = await adm('/draft', { method: 'PUT', body: { settings: { ...base, ...extra } } }); assert.equal(r.status, 200, JSON.stringify(r.data)); await adm('/publish', { method: 'POST' }); return (await s.api('/api/christmas/config')).data; };
  const future = await put({ mode: 'schedule', scheduleStart: iso(3600_000), scheduleEnd: iso(7200_000) });
  assert.equal(future.active, false); assert.ok(future.nextChange);
  const now = await put({ mode: 'schedule', scheduleStart: iso(-60_000), scheduleEnd: iso(3600_000) });
  assert.equal(now.active, true);
  const past = await put({ mode: 'schedule', scheduleStart: iso(-7200_000), scheduleEnd: iso(-60_000) });
  assert.equal(past.active, false); assert.equal(past.nextChange, null);
  const r = await adm('/draft', { method: 'PUT', body: { settings: { ...base, mode: 'schedule', scheduleStart: null } } });
  assert.equal(r.status, 422); assert.ok(r.data.error.fields.scheduleStart);
  await s.close();
});

test('promo banner: needs a title, hidden after it expires', async () => {
  const { s, adm } = await boot();
  const base = (await adm('')).data.draft;
  const t = { ...base.text, hy: { ...base.text.hy, promoTitle: 'Ամանորյա առաջարկ', promoText: 'Նոր նախագծերի համար' } };
  assert.equal((await adm('/draft', { method: 'PUT', body: { settings: { ...base, mode: 'on', promo: { ...base.promo, enabled: true } } } })).status, 422);
  await adm('/draft', { method: 'PUT', body: { settings: { ...base, mode: 'on', text: t, promo: { enabled: true, ctaUrl: '#contact', discount: 15, expiresAt: iso(86400_000) } } } });
  await adm('/publish', { method: 'POST' });
  let c = (await s.api('/api/christmas/config')).data;
  assert.deepEqual(c.promo, { ctaUrl: '#contact', discount: 15, expiresAt: c.promo.expiresAt }); assert.equal(c.text.hy.promoTitle, 'Ամանորյա առաջարկ');
  await adm('/draft', { method: 'PUT', body: { settings: { ...base, mode: 'on', text: t, promo: { enabled: true, ctaUrl: '#contact', discount: 15, expiresAt: iso(-1000) } } } });
  await adm('/publish', { method: 'POST' });
  c = (await s.api('/api/christmas/config')).data;
  assert.equal(c.promo, null); assert.ok(!('promoTitle' in c.text.hy));
  await s.close();
});

test('music: upload validation, licence required, order, public playlist, Range streaming, delete', async () => {
  const { s, adm, upload, dir } = await boot();
  assert.equal((await upload('/tracks', Buffer.from('<html>not audio</html>'), 'audio/mpeg')).status, 415, 'content is sniffed, the declared type is not trusted');
  assert.equal((await upload('/tracks', PNG, 'audio/mpeg')).status, 415);
  const t1 = await upload('/tracks', MP3, 'audio/mpeg', 'Jingle_Bells-orchestral.mp3');
  assert.equal(t1.status, 201); assert.equal(t1.data.track.titleHy, 'Jingle Bells orchestral'); assert.equal(t1.data.track.enabled, false);
  const t2 = (await upload('/tracks', MP3, 'audio/mpeg', 'silent-night.mp3')).data.track;
  assert.equal(readdirSync(dir).length, 2);

  const noLic = await adm(`/tracks/${t1.data.track.id}`, { method: 'PATCH', body: { enabled: true } });
  assert.equal(noLic.status, 422); assert.ok(noLic.data.error.fields.license);
  const ok = await adm(`/tracks/${t1.data.track.id}`, { method: 'PATCH', body: { enabled: true, titleHy: 'Զանգակներ', titleEn: 'Jingle Bells', license: 'Public domain (US Government work)', attribution: 'US Marine Band', sourceUrl: 'https://example.org/rec' } });
  assert.equal(ok.status, 200); assert.equal(ok.data.track.enabled, true);
  assert.equal((await adm(`/tracks/${t2.id}`, { method: 'PATCH', body: { sourceUrl: 'http://insecure.example' } })).status, 422);

  assert.equal((await adm('/tracks/order', { method: 'PUT', body: { ids: [t2.id] } })).status, 422, 'order must list every track');
  const ord = await adm('/tracks/order', { method: 'PUT', body: { ids: [t2.id, t1.data.track.id] } });
  assert.deepEqual(ord.data.tracks.map((x) => x.id), [t2.id, t1.data.track.id]);

  await adm('/mode', { method: 'POST', body: { mode: 'on' } });
  const pub = (await s.api('/api/christmas/config')).data;
  assert.equal(pub.music.enabled, true); assert.equal(pub.music.volume, 20);
  assert.equal(pub.music.tracks.length, 1, 'disabled tracks are never published');
  assert.deepEqual(pub.music.tracks[0].title, { hy: 'Զանգակներ', en: 'Jingle Bells' });
  assert.ok(!('license' in pub.music.tracks[0]));

  const src = pub.music.tracks[0].src;
  const full = await fetch(s.base + src);
  assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'audio/mpeg'); assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal((await full.arrayBuffer()).byteLength, MP3.length);
  const part = await fetch(s.base + src, { headers: { Range: 'bytes=0-9' } });
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), `bytes 0-9/${MP3.length}`); assert.equal((await part.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(s.base + src, { headers: { Range: 'bytes=999999-' } })).status, 416);
  for (const p of ['/media/christmas/../../.env', '/media/christmas/x.mp3', '/media/christmas/' + 'a'.repeat(24) + '.mp3']) assert.equal((await fetch(s.base + p)).status, 404, p);

  const del = await adm(`/tracks/${t1.data.track.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200); assert.equal(del.data.tracks.length, 1);
  assert.equal(readdirSync(dir).length, 1, 'the file is removed with the track');
  assert.equal((await s.api('/api/christmas/config')).data.music.enabled, false);
  await s.close();
});

test('images: upload, use as background, cannot delete while in use', async () => {
  const { s, adm, upload, dir } = await boot();
  assert.equal((await upload('/assets?kind=background', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'.padEnd(64)), 'image/svg+xml', 'x.svg')).status, 415, 'SVG is refused');
  assert.equal((await upload('/assets?kind=other', PNG, 'image/png')).status, 422);
  const up = await upload('/assets?kind=background', PNG, 'image/png', 'snow.png');
  assert.equal(up.status, 201);
  const id = up.data.asset.id;
  assert.equal((await adm(`/assets/${id}`, { method: 'PATCH', body: { alt: 'Ձյունոտ երեկո' } })).data.asset.alt, 'Ձյունոտ երեկո');
  const base = (await adm('')).data.draft;
  assert.equal((await adm('/draft', { method: 'PUT', body: { settings: { ...base, visual: { ...base.visual, decorationAssetIds: [id] } } } })).status, 422, 'a background is not a decoration');
  assert.equal((await adm('/draft', { method: 'PUT', body: { settings: { ...base, mode: 'on', visual: { ...base.visual, backgroundAssetId: id } } } })).status, 200);
  await adm('/publish', { method: 'POST' });
  const pub = (await s.api('/api/christmas/config')).data;
  assert.equal(pub.visual.background.alt, 'Ձյունոտ երեկո'); assert.match(pub.visual.background.url, /^\/media\/christmas\/[a-z0-9]{24}\.png$/);
  assert.equal((await adm(`/assets/${id}`, { method: 'DELETE' })).status, 409);
  await adm('/draft', { method: 'PUT', body: { settings: { ...base, mode: 'on' } } });
  await adm('/publish', { method: 'POST' });
  assert.equal((await adm(`/assets/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal(existsSync(join(dir, pub.visual.background.url.split('/').pop())), false);
  await s.close();
});
