// Christmas Mode: public read-only configuration, protected admin endpoints, uploads (audio + images) and the
// media route that serves them. Settings shape and validation: shared/christmas.js. Schema: 007_christmas_mode.sql.
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { writeFile, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { HttpError, sendJson, readJson } from './http.js';
import { withTransaction } from './db.js';
import {
  defaultSettings, normalizeSettings, isActive, statusLabel, nextChange, safeUrl, sniff,
  AUDIO_EXT, IMAGE_EXT, MEDIA_MIME,
} from '../shared/christmas.js';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const MEDIA_PREFIX = '/media/christmas/';
const MEDIA_NAME = /^[a-z0-9]{24}\.(mp3|ogg|m4a|wav|flac|webm|jpg|png|webp|avif)$/;
const V = 'Խնդրում ենք ուղղել նշված դաշտերը։';
const NOT_FOUND = 'Չի գտնվել։';

const mediaUrl = (name) => MEDIA_PREFIX + name;
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const newFileName = (ext) => randomBytes(12).toString('hex') + '.' + ext; // 24 lowercase hex chars

const trackOut = (r) => ({
  id: r.id, url: mediaUrl(r.file_name), mime: r.mime, sizeBytes: r.size_bytes, originalName: r.original_name,
  titleHy: r.title_hy, titleEn: r.title_en, artist: r.artist, license: r.license, attribution: r.attribution, sourceUrl: r.source_url,
  position: r.position, enabled: r.enabled, createdAt: r.created_at, updatedAt: r.updated_at,
});
const assetOut = (r) => ({ id: r.id, kind: r.kind, url: mediaUrl(r.file_name), mime: r.mime, sizeBytes: r.size_bytes, originalName: r.original_name, alt: r.alt, createdAt: r.created_at });

/** Reads a raw request body up to `limit` bytes (uploads). Refuses early on a too-large Content-Length. */
async function readRaw(req, limit) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'too_large', `Ֆայլը չափազանց մեծ է (առավելագույնը ${Math.round(limit / 1048576)} ՄԲ)։`);
  const chunks = []; let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'too_large', `Ֆայլը չափազանց մեծ է (առավելագույնը ${Math.round(limit / 1048576)} ՄԲ)։`);
    chunks.push(c);
  }
  if (!size) throw new HttpError(422, 'validation_failed', 'Ֆայլը դատարկ է։');
  return Buffer.concat(chunks, size);
}

/** Top-level/second-level keys whose value differs (for the audit log; never the values themselves). */
function changedPaths(a, b) {
  const out = [];
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    const x = a?.[k], y = b?.[k];
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) {
      for (const k2 of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[k2]) !== JSON.stringify(y[k2])) out.push(`${k}.${k2}`);
    } else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(k);
  }
  return out.slice(0, 60);
}

export function registerChristmas({ R, db, config, guard, sessionFrom, params, count, intParam }) {
  const dir = config.christmasUploadDir;
  const maxAudio = config.christmasMaxAudioMb * 1048576, maxImage = config.christmasMaxImageMb * 1048576;
  const ensureDir = () => mkdirSync(dir, { recursive: true });

  // ---------- cached state (invalidated on every admin write; short TTL for multi-instance setups) ----------
  let cache = null;
  const CACHE_MS = 15_000;
  const invalidate = () => { cache = null; };
  async function load() {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache;
    const [s, t, a] = await Promise.all([
      db.query('SELECT * FROM christmas_settings WHERE id'),
      db.query('SELECT * FROM christmas_tracks ORDER BY position, id'),
      db.query('SELECT * FROM christmas_assets ORDER BY id'),
    ]);
    const row = s.rows[0] || { draft: {}, published: {}, version: 0 };
    cache = {
      at: Date.now(), row,
      draft: normalizeSettings(row.draft).value, published: normalizeSettings(row.published).value,
      tracks: t.rows, assets: a.rows,
    };
    return cache;
  }

  const audit = (c, ctx, action, details = {}) =>
    c.query('INSERT INTO christmas_audit_log (admin_id, admin_name, action, details) VALUES ($1, $2, $3, $4)', [ctx.session.admin_id, ctx.session.username, action, JSON.stringify(details)]);
  const bump = (c, ctx) => c.query('UPDATE christmas_settings SET version = version + 1, updated_at = now(), updated_by = $1 WHERE id', [ctx.session.username]);

  /** What visitors receive. Only what the page needs: no schedule, no licence notes, no admin names, no file names of disabled items. */
  function publicConfig(state, s, { preview = false } = {}) {
    const now = Date.now();
    const active = preview || isActive(s, now);
    const base = { active, preview, version: state.row.version, serverTime: new Date(now).toISOString(), nextChange: preview ? null : nextChange(s, now) };
    if (!active) return base;
    const assetById = new Map(state.assets.map((r) => [r.id, r]));
    const asset = (id) => { const r = assetById.get(id); return r ? { url: mediaUrl(r.file_name), alt: r.alt } : null; };
    const promoLive = s.promo.enabled && s.text.hy.promoTitle && (!s.promo.expiresAt || Date.parse(s.promo.expiresAt) > now);
    const text = {};
    for (const [lang, t] of Object.entries(s.text)) {
      const { promoTitle, promoText, promoCta, ...rest } = t;
      text[lang] = promoLive ? t : rest;
    }
    const tracks = s.music.enabled ? state.tracks.filter((r) => r.enabled).map((r) => ({
      id: r.id, src: mediaUrl(r.file_name), type: r.mime, title: { hy: r.title_hy, en: r.title_en || r.title_hy }, artist: r.artist, attribution: r.attribution,
    })) : [];
    return {
      ...base,
      visual: { ...s.visual, background: s.visual.backgroundAssetId ? asset(s.visual.backgroundAssetId) : null, decorations: s.visual.decorationAssetIds.map(asset).filter(Boolean), backgroundAssetId: undefined, decorationAssetIds: undefined },
      interactive: s.interactive,
      partners: s.partners.enabled ? s.partners.items : [],
      music: { enabled: s.music.enabled && tracks.length > 0, autoplay: s.music.autoplay, volume: s.music.volume, shuffle: s.music.shuffle, crossfade: s.music.crossfade, tracks },
      promo: promoLive ? { ctaUrl: s.promo.ctaUrl, discount: s.promo.discount, expiresAt: s.promo.expiresAt } : null,
      text,
    };
  }

  // ---------- public ----------
  R('GET', '/api/christmas/config', {}, async (ctx) => {
    guard(ctx, 'xmas-config', 240, 60_000);
    const state = await load();
    if (ctx.url.searchParams.get('preview') === '1') {
      const s = await sessionFrom(ctx.req); // preview = the unpublished draft, forced on, for a signed-in admin only
      if (s) return sendJson(ctx.res, 200, publicConfig(state, state.draft, { preview: true }), NO_STORE);
    }
    sendJson(ctx.res, 200, publicConfig(state, state.published), { 'Cache-Control': 'no-cache, max-age=0' });
  });

  // ---------- admin ----------
  const A = '/api/admin/christmas';
  async function adminState() {
    invalidate();
    const st = await load();
    const now = Date.now();
    return {
      draft: st.draft, published: st.published, defaults: defaultSettings(),
      hasUnpublished: JSON.stringify(st.draft) !== JSON.stringify(st.published),
      status: { active: isActive(st.published, now), label: statusLabel(st.published, now), nextChange: nextChange(st.published, now) },
      version: st.row.version, publishedAt: st.row.published_at || null, updatedAt: st.row.updated_at || null, updatedBy: st.row.updated_by || null,
      tracks: st.tracks.map(trackOut), assets: st.assets.map(assetOut),
      limits: { audioMb: config.christmasMaxAudioMb, imageMb: config.christmasMaxImageMb },
      serverTime: new Date(now).toISOString(),
    };
  }
  const assetsExist = async (c, s) => {
    const ids = [s.visual.backgroundAssetId, ...s.visual.decorationAssetIds].filter(Boolean);
    if (!ids.length) return;
    const { rows } = await c.query('SELECT id, kind FROM christmas_assets WHERE id = ANY($1::int[])', [ids]);
    const kinds = new Map(rows.map((r) => [r.id, r.kind]));
    const fields = {};
    if (s.visual.backgroundAssetId && kinds.get(s.visual.backgroundAssetId) !== 'background') fields['visual.backgroundAssetId'] = 'Ֆոնային պատկերը չի գտնվել։';
    if (s.visual.decorationAssetIds.some((id) => kinds.get(id) !== 'decoration')) fields['visual.decorationAssetIds'] = 'Դեկորատիվ պատկերներից մեկը չի գտնվել։';
    if (Object.keys(fields).length) throw new HttpError(422, 'validation_failed', V, fields);
  };

  R('GET', A, { auth: true }, async (ctx) => sendJson(ctx.res, 200, await adminState(), NO_STORE));

  R('PUT', `${A}/draft`, { auth: true }, async (ctx) => {
    const body = await readJson(ctx.req, 60_000);
    const v = normalizeSettings(body.settings);
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    await withTransaction(db, async (c) => {
      await assetsExist(c, v.value);
      const cur = (await c.query('SELECT draft FROM christmas_settings WHERE id FOR UPDATE')).rows[0];
      const changed = changedPaths(normalizeSettings(cur?.draft).value, v.value);
      await c.query('UPDATE christmas_settings SET draft = $1 WHERE id', [JSON.stringify(v.value)]);
      await bump(c, ctx);
      if (changed.length) await audit(c, ctx, 'draft.save', { changed });
    });
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  R('POST', `${A}/publish`, { auth: true }, async (ctx) => {
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT draft, published FROM christmas_settings WHERE id FOR UPDATE')).rows[0];
      const draft = normalizeSettings(cur.draft);
      if (!draft.ok) throw new HttpError(422, 'validation_failed', V, draft.errors);
      await assetsExist(c, draft.value);
      const changed = changedPaths(normalizeSettings(cur.published).value, draft.value);
      await c.query('UPDATE christmas_settings SET published = draft, published_at = now() WHERE id');
      await bump(c, ctx);
      await audit(c, ctx, 'publish', { changed, mode: draft.value.mode });
    });
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  // Restore defaults into the DRAFT (nothing reaches visitors until it is published). Uploaded files are kept.
  R('POST', `${A}/reset`, { auth: true }, async (ctx) => {
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT draft FROM christmas_settings WHERE id FOR UPDATE')).rows[0];
      const keepMode = normalizeSettings(cur.draft).value;
      const d = { ...defaultSettings(), mode: keepMode.mode, scheduleStart: keepMode.scheduleStart, scheduleEnd: keepMode.scheduleEnd };
      await c.query('UPDATE christmas_settings SET draft = $1 WHERE id', [JSON.stringify(d)]);
      await bump(c, ctx);
      await audit(c, ctx, 'draft.reset_defaults');
    });
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  // Main switch: turns Christmas Mode on/off for visitors immediately (published AND draft, so they stay in sync).
  R('POST', `${A}/mode`, { auth: true }, async (ctx) => {
    const b = await readJson(ctx.req, 1000);
    if (!['on', 'off'].includes(b.mode)) throw new HttpError(422, 'validation_failed', V, { mode: 'Անվավեր ռեժիմ։' });
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT draft, published FROM christmas_settings WHERE id FOR UPDATE')).rows[0];
      const pub = normalizeSettings(cur.published).value, dr = normalizeSettings(cur.draft).value;
      await c.query('UPDATE christmas_settings SET published = $1, draft = $2, published_at = now() WHERE id', [JSON.stringify({ ...pub, mode: b.mode }), JSON.stringify({ ...dr, mode: b.mode })]);
      await bump(c, ctx);
      await audit(c, ctx, 'mode.switch', { from: pub.mode, to: b.mode });
    });
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  R('GET', `${A}/audit`, { auth: true }, async (ctx) => {
    const q = ctx.url.searchParams, pageSize = intParam(q.get('pageSize'), 30, 1, 100);
    const total = await count('SELECT COUNT(*)::int AS c FROM christmas_audit_log', []);
    const page = Math.min(intParam(q.get('page'), 1, 1, 1e6), Math.max(1, Math.ceil(total / pageSize)));
    const { rows } = await db.query('SELECT * FROM christmas_audit_log ORDER BY id DESC LIMIT $1 OFFSET $2', [pageSize, (page - 1) * pageSize]);
    sendJson(ctx.res, 200, { items: rows.map((r) => ({ id: r.id, adminName: r.admin_name, action: r.action, details: r.details, createdAt: r.created_at })), total, page, pageSize }, NO_STORE);
  });

  // ---------- uploads ----------
  async function storeUpload(ctx, kind) {
    guard(ctx, 'xmas-upload', 60, 60 * 60_000);
    const isAudio = kind === 'audio';
    const buf = await readRaw(ctx.req, isAudio ? maxAudio : maxImage);
    const ext = sniff(buf);
    if (!ext || !(isAudio ? AUDIO_EXT : IMAGE_EXT).has(ext)) {
      throw new HttpError(415, 'unsupported_media_type', isAudio ? 'Աջակցվում են միայն MP3, M4A/AAC, OGG/Opus, WebM, WAV և FLAC աուդիո ֆայլեր։' : 'Աջակցվում են միայն JPEG, PNG, WebP և AVIF պատկերներ։');
    }
    let original = '';
    try { original = clean(decodeURIComponent(String(ctx.req.headers['x-file-name'] || '')), 200); } catch { original = ''; }
    ensureDir();
    const name = newFileName(ext);
    await writeFile(resolve(dir, name), buf, { flag: 'wx', mode: 0o644 });
    return { name, ext, size: buf.length, original, mime: MEDIA_MIME[ext] };
  }
  const removeFile = (name) => (MEDIA_NAME.test(name) ? unlink(resolve(dir, name)).catch((e) => { if (e.code !== 'ENOENT') console.error('[christmas] could not delete file:', e.code); }) : Promise.resolve());

  R('POST', `${A}/tracks`, { auth: true }, async (ctx) => {
    const f = await storeUpload(ctx, 'audio');
    const title = clean(f.original.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' '), 120) || 'Ամանորյա մեղեդի';
    try {
      const row = await withTransaction(db, async (c) => {
        const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM christmas_tracks')).rows[0].p;
        const r = (await c.query('INSERT INTO christmas_tracks (file_name, mime, size_bytes, original_name, title_hy, position) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [f.name, f.mime, f.size, f.original, title, pos])).rows[0];
        await bump(c, ctx);
        await audit(c, ctx, 'track.upload', { trackId: r.id, title, sizeBytes: f.size, format: f.ext });
        return r;
      });
      invalidate();
      sendJson(ctx.res, 201, { track: trackOut(row) }, NO_STORE);
    } catch (e) { await removeFile(f.name); throw e; }
  });

  const trackById = async (c, id, lock = false) => {
    const r = /^\d{1,9}$/.test(id) ? (await c.query(`SELECT * FROM christmas_tracks WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [Number(id)])).rows[0] : null;
    if (!r) throw new HttpError(404, 'not_found', NOT_FOUND);
    return r;
  };

  R('PATCH', `${A}/tracks/:id`, { auth: true }, async (ctx) => {
    const b = await readJson(ctx.req, 6000);
    const row = await withTransaction(db, async (c) => {
      const cur = await trackById(c, ctx.params.id, true);
      const next = {
        title_hy: b.titleHy === undefined ? cur.title_hy : clean(b.titleHy, 1000),
        title_en: b.titleEn === undefined ? cur.title_en : clean(b.titleEn, 1000),
        artist: b.artist === undefined ? cur.artist : clean(b.artist, 1000),
        license: b.license === undefined ? cur.license : clean(b.license, 1000),
        attribution: b.attribution === undefined ? cur.attribution : clean(b.attribution, 1000),
        source_url: b.sourceUrl === undefined ? cur.source_url : (clean(b.sourceUrl, 1000)),
        enabled: b.enabled === undefined ? cur.enabled : b.enabled,
      };
      const fields = {};
      if (!next.title_hy) fields.titleHy = 'Լրացրեք անվանումը (հայերեն)։';
      for (const [k, f, max] of [['title_hy', 'titleHy', 120], ['title_en', 'titleEn', 120], ['artist', 'artist', 120], ['license', 'license', 300], ['attribution', 'attribution', 300]]) if (next[k].length > max) fields[f] = `Առավելագույնը ${max} նիշ։`;
      if (next.source_url) { const u = safeUrl(next.source_url); if (!u || !u.startsWith('https://')) fields.sourceUrl = 'Աղբյուրի հղումը պետք է սկսվի https://-ով։'; else next.source_url = u; }
      if (typeof next.enabled !== 'boolean') fields.enabled = 'Անվավեր արժեք։';
      if (next.enabled && !next.license) fields.license = 'Ձայնագրությունը միացնելուց առաջ նշեք դրա լիցենզիան (օր.՝ «Հանրային սեփականություն» կամ լիցենզիայի պայմանագրի համարը)։';
      if (Object.keys(fields).length) throw new HttpError(422, 'validation_failed', V, fields);
      const r = (await c.query('UPDATE christmas_tracks SET title_hy=$1, title_en=$2, artist=$3, license=$4, attribution=$5, source_url=$6, enabled=$7, updated_at=now() WHERE id=$8 RETURNING *',
        [next.title_hy, next.title_en, next.artist, next.license, next.attribution, next.source_url, next.enabled, cur.id])).rows[0];
      const changed = Object.keys(next).filter((k) => next[k] !== cur[k]);
      await bump(c, ctx);
      if (changed.length) await audit(c, ctx, 'track.update', { trackId: cur.id, changed });
      return r;
    });
    invalidate();
    sendJson(ctx.res, 200, { track: trackOut(row) }, NO_STORE);
  });

  R('PUT', `${A}/tracks/order`, { auth: true }, async (ctx) => {
    const b = await readJson(ctx.req, 20_000);
    const ids = Array.isArray(b.ids) ? b.ids : null;
    await withTransaction(db, async (c) => {
      const all = (await c.query('SELECT id FROM christmas_tracks ORDER BY id FOR UPDATE')).rows.map((r) => r.id);
      if (!ids || ids.length !== all.length || new Set(ids).size !== ids.length || !ids.every((x) => all.includes(x))) throw new HttpError(422, 'validation_failed', 'Հերթականությունը պետք է ներառի բոլոր ձայնագրությունները մեկական անգամ։');
      for (let i = 0; i < ids.length; i++) await c.query('UPDATE christmas_tracks SET position = $1 WHERE id = $2', [i + 1, ids[i]]);
      await bump(c, ctx);
      await audit(c, ctx, 'track.reorder', { ids });
    });
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  R('DELETE', `${A}/tracks/:id`, { auth: true }, async (ctx) => {
    const cur = await withTransaction(db, async (c) => {
      const r = await trackById(c, ctx.params.id, true);
      await c.query('DELETE FROM christmas_tracks WHERE id = $1', [r.id]);
      await bump(c, ctx);
      await audit(c, ctx, 'track.delete', { trackId: r.id, title: r.title_hy, license: r.license });
      return r;
    });
    await removeFile(cur.file_name);
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  R('POST', `${A}/assets`, { auth: true }, async (ctx) => {
    const kind = ctx.url.searchParams.get('kind');
    if (!['background', 'decoration'].includes(kind)) throw new HttpError(422, 'validation_failed', V, { kind: 'Անվավեր տեսակ։' });
    const f = await storeUpload(ctx, 'image');
    try {
      const row = await withTransaction(db, async (c) => {
        const r = (await c.query('INSERT INTO christmas_assets (kind, file_name, mime, size_bytes, original_name) VALUES ($1, $2, $3, $4, $5) RETURNING *', [kind, f.name, f.mime, f.size, f.original])).rows[0];
        await bump(c, ctx);
        await audit(c, ctx, 'asset.upload', { assetId: r.id, kind, sizeBytes: f.size, format: f.ext });
        return r;
      });
      invalidate();
      sendJson(ctx.res, 201, { asset: assetOut(row) }, NO_STORE);
    } catch (e) { await removeFile(f.name); throw e; }
  });

  R('PATCH', `${A}/assets/:id`, { auth: true }, async (ctx) => {
    const b = await readJson(ctx.req, 2000);
    const alt = clean(b.alt, 1000);
    if (alt.length > 200) throw new HttpError(422, 'validation_failed', V, { alt: 'Առավելագույնը 200 նիշ։' });
    const row = await withTransaction(db, async (c) => {
      const r = /^\d{1,9}$/.test(ctx.params.id) ? (await c.query('UPDATE christmas_assets SET alt = $1 WHERE id = $2 RETURNING *', [alt, Number(ctx.params.id)])).rows[0] : null;
      if (!r) throw new HttpError(404, 'not_found', NOT_FOUND);
      await bump(c, ctx);
      await audit(c, ctx, 'asset.update', { assetId: r.id });
      return r;
    });
    invalidate();
    sendJson(ctx.res, 200, { asset: assetOut(row) }, NO_STORE);
  });

  R('DELETE', `${A}/assets/:id`, { auth: true }, async (ctx) => {
    const cur = await withTransaction(db, async (c) => {
      const r = /^\d{1,9}$/.test(ctx.params.id) ? (await c.query('SELECT * FROM christmas_assets WHERE id = $1 FOR UPDATE', [Number(ctx.params.id)])).rows[0] : null;
      if (!r) throw new HttpError(404, 'not_found', NOT_FOUND);
      const s = (await c.query('SELECT draft, published FROM christmas_settings WHERE id FOR UPDATE')).rows[0];
      const used = [s.draft, s.published].map((x) => normalizeSettings(x).value).some((x) => x.visual.backgroundAssetId === r.id || x.visual.decorationAssetIds.includes(r.id));
      if (used) throw new HttpError(409, 'in_use', 'Պատկերն օգտագործվում է կարգավորումներում (սևագրում կամ հրապարակված տարբերակում)։ Նախ հեռացրեք այն այնտեղից և հրապարակեք։');
      await c.query('DELETE FROM christmas_assets WHERE id = $1', [r.id]);
      await bump(c, ctx);
      await audit(c, ctx, 'asset.delete', { assetId: r.id, kind: r.kind });
      return r;
    });
    await removeFile(cur.file_name);
    sendJson(ctx.res, 200, await adminState(), NO_STORE);
  });

  // used by the sales platform: Christmas-linked promotions follow the published mode/schedule
  return { invalidate, isActive: async () => isActive((await load()).published) };
}

/**
 * Serves uploaded Christmas media from CHRISTMAS_UPLOAD_DIR at /media/christmas/<random-name>.<ext>.
 * Supports HTTP Range requests (required by Safari/iOS for audio). Returns true when it handled the request.
 */
export function serveChristmasMedia(dir, req, res, pathname) {
  if (!pathname.startsWith(MEDIA_PREFIX)) return false;
  const name = pathname.slice(MEDIA_PREFIX.length);
  if (!MEDIA_NAME.test(name) || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  const file = resolve(dir, name);
  if (!file.startsWith(resolve(dir) + sep)) return false;
  let st;
  try { st = statSync(file); } catch { return false; }
  if (!st.isFile()) return false;
  const type = MEDIA_MIME[name.split('.').pop()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable', 'Last-Modified': st.mtime.toUTCString() };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
    start = Math.max(0, start); end = Math.min(end, st.size - 1);
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return true; }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end(), true;
    createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end(), true;
  createReadStream(file).pipe(res);
  return true;
}
