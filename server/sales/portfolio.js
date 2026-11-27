// Portfolio: public read API (published projects only; drafts for a signed-in admin with ?preview=1) and the admin
// API (projects, categories, media uploads, ordering, publishing). Schema: 008_sales_platform.sql.
import { HttpError, sendJson, readJson } from '../http.js';
import { withTransaction, isUnique } from '../db.js';
import { normalizeProject, normalizeCategory, line, ROLE_AREAS } from '../../shared/sales.js';
import { readRaw, sniffFile, imageSize, originalNameOf, PORTFOLIO_IMAGE, PORTFOLIO_VIDEO, MIME } from './files.js';

const ROLES = ROLE_AREAS.portfolio;
const V = 'Խնդրում ենք ուղղել նշված դաշտերը։';
const NF = 'Չի գտնվել։';

export const mediaOut = (m) => m && ({ id: m.id, kind: m.kind, role: m.role, url: m.url, thumb: m.thumb_url || m.url, width: m.width, height: m.height, alt: m.alt || {}, visible: m.visible, position: m.position, mime: m.mime, sizeBytes: m.size_bytes });
const catOut = (c) => ({ id: c.id, slug: c.slug, i18n: c.i18n, position: c.position, active: c.active });

export function registerPortfolio(k) {
  const { R, db, cache, audit, guard, sessionFrom, store, config, NO_STORE, idParam } = k;

  // ---------- reading ----------
  async function loadAll({ includeDrafts = false } = {}) {
    const key = includeDrafts ? 'portfolio:all' : 'portfolio:pub';
    return cache.get(key, async () => {
      const [cats, projects, media] = await Promise.all([
        db.query('SELECT * FROM portfolio_categories ORDER BY position, id'),
        db.query(`SELECT * FROM portfolio_projects WHERE status ${includeDrafts ? "<> 'archived'" : "= 'published'"} ORDER BY position, id`),
        db.query('SELECT * FROM portfolio_media WHERE visible ORDER BY position, id'),
      ]);
      const byProject = new Map();
      for (const m of media.rows) { if (!byProject.has(m.project_id)) byProject.set(m.project_id, []); byProject.get(m.project_id).push(m); }
      const catById = new Map(cats.rows.map((c) => [c.id, c]));
      const list = projects.rows.map((p) => {
        const ms = byProject.get(p.id) || [];
        const cover = ms.find((m) => m.id === p.cover_media_id && m.kind === 'image') || ms.find((m) => m.kind === 'image') || null;
        const c = catById.get(p.category_id);
        return {
          id: p.id, slug: p.slug, status: p.status, featured: p.featured, showOnHome: p.show_on_home,
          category: c && c.active ? { slug: c.slug, i18n: c.i18n } : null,
          i18n: p.i18n, technologies: p.technologies, liveUrl: p.live_url, appStoreUrl: p.app_store_url, playStoreUrl: p.play_store_url,
          completedOn: p.completed_on ? String(p.completed_on instanceof Date ? p.completed_on.toISOString().slice(0, 10) : p.completed_on).slice(0, 10) : null,
          projectState: p.project_state, cover: mediaOut(cover), media: ms.map(mediaOut), updatedAt: p.updated_at,
        };
      });
      const used = new Set(list.map((p) => p.category?.slug).filter(Boolean));
      return { categories: cats.rows.filter((c) => c.active && used.has(c.slug)).map((c) => ({ slug: c.slug, i18n: c.i18n, count: list.filter((p) => p.category?.slug === c.slug).length })), projects: list };
    });
  }
  k.portfolio = { loadAll };

  const card = (p) => ({ slug: p.slug, featured: p.featured, showOnHome: p.showOnHome, category: p.category, i18n: { hy: { name: p.i18n.hy?.name, client: p.i18n.hy?.client, short: p.i18n.hy?.short }, en: { name: p.i18n.en?.name, client: p.i18n.en?.client, short: p.i18n.en?.short } }, cover: p.cover, mediaCount: p.media.length, liveUrl: p.liveUrl, status: p.status });
  const isPreview = async (ctx) => ctx.url.searchParams.get('preview') === '1' && !!(await sessionFrom(ctx.req));

  R('GET', '/api/portfolio', {}, async (ctx) => {
    guard(ctx, 'pub-read', 600, 60_000);
    const preview = await isPreview(ctx);
    const d = await loadAll({ includeDrafts: preview });
    sendJson(ctx.res, 200, { preview, categories: d.categories, projects: d.projects.map(card) }, preview ? NO_STORE : { 'Cache-Control': 'no-cache' });
  });
  R('GET', '/api/portfolio/:slug', {}, async (ctx) => {
    guard(ctx, 'pub-read', 600, 60_000);
    const preview = await isPreview(ctx);
    const d = await loadAll({ includeDrafts: preview });
    const i = d.projects.findIndex((p) => p.slug === ctx.params.slug);
    if (i < 0) throw new HttpError(404, 'not_found', NF);
    const p = d.projects[i];
    const related = d.projects.filter((x) => x.slug !== p.slug && x.category?.slug === p.category?.slug).slice(0, 3).map(card);
    const nav = { prev: d.projects[i - 1] ? card(d.projects[i - 1]) : null, next: d.projects[i + 1] ? card(d.projects[i + 1]) : null };
    sendJson(ctx.res, 200, { preview, project: p, related, nav }, preview ? NO_STORE : { 'Cache-Control': 'no-cache' });
  });

  // ---------- admin ----------
  const A = '/api/admin/portfolio';
  const opt = { auth: true, roles: ROLES };
  const projectById = async (c, id, lock = false) => {
    const r = (await c.query(`SELECT * FROM portfolio_projects WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [idParam(id)])).rows[0];
    if (!r) throw new HttpError(404, 'not_found', NF);
    return r;
  };
  const adminProject = async (p) => {
    const media = (await db.query('SELECT * FROM portfolio_media WHERE project_id = $1 ORDER BY position, id', [p.id])).rows.map(mediaOut);
    return {
      id: p.id, slug: p.slug, categoryId: p.category_id, status: p.status, featured: p.featured, showOnHome: p.show_on_home, position: p.position,
      i18n: p.i18n, technologies: p.technologies, liveUrl: p.live_url, appStoreUrl: p.app_store_url, playStoreUrl: p.play_store_url,
      completedOn: p.completed_on ? String(p.completed_on instanceof Date ? p.completed_on.toISOString() : p.completed_on).slice(0, 10) : null,
      projectState: p.project_state, coverMediaId: p.cover_media_id, views: p.views, source: p.source, publishedAt: p.published_at, updatedAt: p.updated_at, updatedBy: p.updated_by, media,
    };
  };
  const searchText = (v) => [v.slug, ...['hy', 'en'].flatMap((l) => [v.i18n[l].name, v.i18n[l].client, v.i18n[l].short]), v.liveUrl, ...v.technologies].join(' ').toLowerCase();

  R('GET', A, opt, async (ctx) => {
    const [cats, projects, counts] = await Promise.all([
      db.query('SELECT * FROM portfolio_categories ORDER BY position, id'),
      db.query('SELECT * FROM portfolio_projects ORDER BY position, id'),
      db.query('SELECT project_id, COUNT(*)::int AS n FROM portfolio_media GROUP BY project_id'),
    ]);
    const cnt = new Map(counts.rows.map((r) => [r.project_id, r.n]));
    const covers = new Map((await db.query('SELECT p.id, m.thumb_url, m.url FROM portfolio_projects p JOIN portfolio_media m ON m.id = p.cover_media_id')).rows.map((r) => [r.id, r.thumb_url || r.url]));
    sendJson(ctx.res, 200, {
      categories: cats.rows.map(catOut),
      projects: projects.rows.map((p) => ({ id: p.id, slug: p.slug, status: p.status, featured: p.featured, showOnHome: p.show_on_home, categoryId: p.category_id, name: p.i18n?.hy?.name || p.slug, client: p.i18n?.hy?.client || '', views: p.views, media: cnt.get(p.id) || 0, cover: covers.get(p.id) || null, updatedAt: p.updated_at })),
    }, NO_STORE);
  });

  R('GET', `${A}/projects/:id`, opt, async (ctx) => sendJson(ctx.res, 200, { project: await adminProject(await projectById(db, ctx.params.id)) }, NO_STORE));

  const saveProject = async (ctx, id) => {
    const b = await readJson(ctx.req, 80_000);
    const v = normalizeProject(b);
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    const x = v.value;
    try {
      const row = await withTransaction(db, async (c) => {
        if (x.categoryId != null && !(await c.query('SELECT 1 FROM portfolio_categories WHERE id = $1', [x.categoryId])).rows.length) throw new HttpError(422, 'validation_failed', V, { categoryId: 'Կատեգորիան չի գտնվել։' });
        const vals = [x.slug, x.categoryId, x.featured, x.showOnHome, JSON.stringify(x.i18n), x.technologies, x.liveUrl, x.appStoreUrl, x.playStoreUrl, x.completedOn, x.projectState, searchText(x), ctx.session.username];
        let r;
        if (id == null) {
          const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM portfolio_projects')).rows[0].p;
          r = (await c.query(`INSERT INTO portfolio_projects (slug, category_id, featured, show_on_home, i18n, technologies, live_url, app_store_url, play_store_url, completed_on, project_state, search_text, updated_by, position)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`, [...vals, pos])).rows[0];
          await audit(c, ctx, 'portfolio', r.id, 'create', { slug: r.slug });
        } else {
          const cur = await projectById(c, id, true);
          r = (await c.query(`UPDATE portfolio_projects SET slug=$1, category_id=$2, featured=$3, show_on_home=$4, i18n=$5, technologies=$6, live_url=$7, app_store_url=$8, play_store_url=$9, completed_on=$10, project_state=$11, search_text=$12, updated_by=$13, updated_at=now() WHERE id=$14 RETURNING *`, [...vals, cur.id])).rows[0];
          await audit(c, ctx, 'portfolio', r.id, 'update', { slug: r.slug });
        }
        return r;
      });
      cache.clear('portfolio');
      sendJson(ctx.res, id == null ? 201 : 200, { project: await adminProject(row) }, NO_STORE);
    } catch (e) {
      if (isUnique(e, 'slug')) throw new HttpError(422, 'validation_failed', V, { slug: 'Այս հասցեն (slug) արդեն օգտագործվում է։' });
      throw e;
    }
  };
  R('POST', `${A}/projects`, opt, (ctx) => saveProject(ctx, null));
  R('PUT', `${A}/projects/:id`, opt, (ctx) => saveProject(ctx, ctx.params.id));

  R('POST', `${A}/projects/:id/status`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 500);
    if (!['draft', 'published', 'archived'].includes(b.status)) throw new HttpError(422, 'validation_failed', V, { status: 'Անվավեր կարգավիճակ։' });
    const row = await withTransaction(db, async (c) => {
      const cur = await projectById(c, ctx.params.id, true);
      if (b.status === 'published' && !cur.i18n?.hy?.name) throw new HttpError(422, 'validation_failed', 'Հրապարակելուց առաջ լրացրեք անվանումը (հայերեն)։');
      const r = (await c.query(`UPDATE portfolio_projects SET status = $1, published_at = CASE WHEN $1 = 'published' THEN COALESCE(published_at, now()) ELSE published_at END, updated_at = now(), updated_by = $2 WHERE id = $3 RETURNING *`, [b.status, ctx.session.username, cur.id])).rows[0];
      await audit(c, ctx, 'portfolio', cur.id, 'status', { from: cur.status, to: b.status });
      return r;
    });
    cache.clear('portfolio');
    sendJson(ctx.res, 200, { project: await adminProject(row) }, NO_STORE);
  });

  R('DELETE', `${A}/projects/:id`, opt, async (ctx) => {
    const files = await withTransaction(db, async (c) => {
      const cur = await projectById(c, ctx.params.id, true);
      if (cur.status !== 'archived') throw new HttpError(409, 'not_archived', 'Նախ արխիվացրեք նախագիծը, ապա ջնջեք։');
      const f = (await c.query('SELECT file_name FROM portfolio_media WHERE project_id = $1 AND file_name IS NOT NULL', [cur.id])).rows.map((r) => r.file_name);
      await c.query('UPDATE portfolio_projects SET cover_media_id = NULL WHERE id = $1', [cur.id]);
      await c.query('DELETE FROM portfolio_projects WHERE id = $1', [cur.id]);
      await audit(c, ctx, 'portfolio', cur.id, 'delete', { slug: cur.slug, name: cur.i18n?.hy?.name });
      return f;
    });
    await Promise.all(files.map((f) => store.remove(f)));
    cache.clear('portfolio');
    sendJson(ctx.res, 200, { ok: true }, NO_STORE);
  });

  const reorder = (table, entity, scopeSql = '', scopeArgs = []) => async (ctx) => {
    const b = await readJson(ctx.req, 40_000);
    const ids = Array.isArray(b.ids) ? b.ids : null;
    await withTransaction(db, async (c) => {
      const all = (await c.query(`SELECT id FROM ${table} ${scopeSql} ORDER BY id FOR UPDATE`, scopeArgs(ctx))).rows.map((r) => r.id);
      if (!ids || ids.length !== all.length || new Set(ids).size !== ids.length || !ids.every((x) => all.includes(x))) throw new HttpError(422, 'validation_failed', 'Հերթականությունը պետք է ներառի բոլոր տարրերը մեկական անգամ։');
      for (let i = 0; i < ids.length; i++) await c.query(`UPDATE ${table} SET position = $1 WHERE id = $2`, [i + 1, ids[i]]);
      await audit(c, ctx, entity, null, 'reorder', { ids });
    });
    cache.clear('portfolio');
    sendJson(ctx.res, 200, { ok: true }, NO_STORE);
  };
  R('PUT', `${A}/order`, opt, reorder('portfolio_projects', 'portfolio', '', () => []));
  R('PUT', `${A}/projects/:id/media-order`, opt, reorder('portfolio_media', 'portfolio_media', 'WHERE project_id = $1', (ctx) => [idParam(ctx.params.id)]));
  R('PUT', `${A}/categories-order`, opt, reorder('portfolio_categories', 'portfolio_category', '', () => []));

  // media upload: raw body (image or video), ?role=gallery|desktop|mobile
  R('POST', `${A}/projects/:id/media`, opt, async (ctx) => {
    guard(ctx, 'pf-upload', 120, 60 * 60_000);
    const role = ctx.url.searchParams.get('role') || 'gallery';
    if (!['gallery', 'desktop', 'mobile'].includes(role)) throw new HttpError(422, 'validation_failed', V, { role: 'Անվավեր դեր։' });
    const project = await projectById(db, ctx.params.id);
    const buf = await readRaw(ctx.req, config.portfolioMaxVideoMb * 1048576);
    const ext = sniffFile(buf);
    const isImg = PORTFOLIO_IMAGE.has(ext), isVid = PORTFOLIO_VIDEO.has(ext);
    if (!isImg && !isVid) throw new HttpError(415, 'unsupported_media_type', 'Աջակցվում են JPEG, PNG, WebP, AVIF պատկերներ և MP4, WebM տեսանյութեր։');
    if (isImg && buf.length > config.portfolioMaxImageMb * 1048576) throw new HttpError(413, 'too_large', `Պատկերը չափազանց մեծ է (առավելագույնը ${config.portfolioMaxImageMb} ՄԲ)։`);
    const size = isImg ? imageSize(buf, ext) : null;
    const name = await store.save(buf, ext);
    const original = originalNameOf(ctx.req);
    try {
      const row = await withTransaction(db, async (c) => {
        const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM portfolio_media WHERE project_id = $1', [project.id])).rows[0].p;
        const label = project.i18n?.hy?.name || project.slug;
        const alt = { hy: `${label} — պատկեր ${pos}`, en: `${project.i18n?.en?.name || label} — image ${pos}` };
        const r = (await c.query(`INSERT INTO portfolio_media (project_id, kind, role, url, file_name, mime, size_bytes, width, height, alt, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [project.id, isImg ? 'image' : 'video', role, '/media/portfolio/' + name, name, MIME[ext], buf.length, size?.width || null, size?.height || null, JSON.stringify(alt), pos])).rows[0];
        if (isImg && !project.cover_media_id) await c.query('UPDATE portfolio_projects SET cover_media_id = $1 WHERE id = $2', [r.id, project.id]);
        await c.query('UPDATE portfolio_projects SET updated_at = now(), updated_by = $1 WHERE id = $2', [ctx.session.username, project.id]);
        await audit(c, ctx, 'portfolio', project.id, 'media.upload', { mediaId: r.id, kind: r.kind, sizeBytes: buf.length, original });
        return r;
      });
      cache.clear('portfolio');
      sendJson(ctx.res, 201, { media: mediaOut(row) }, NO_STORE);
    } catch (e) { await store.remove(name); throw e; }
  });

  const mediaById = async (c, id, lock) => {
    const r = (await c.query(`SELECT * FROM portfolio_media WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [idParam(id)])).rows[0];
    if (!r) throw new HttpError(404, 'not_found', NF);
    return r;
  };
  R('PATCH', `${A}/media/:id`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 4000);
    const errors = {};
    const row = await withTransaction(db, async (c) => {
      const cur = await mediaById(c, ctx.params.id, true);
      const alt = b.alt === undefined ? cur.alt : { hy: line(b.alt?.hy, 200).slice(0, 200), en: line(b.alt?.en, 200).slice(0, 200) };
      const role = b.role === undefined ? cur.role : b.role;
      if (!['gallery', 'desktop', 'mobile'].includes(role)) errors.role = 'Անվավեր դեր։';
      const visible = b.visible === undefined ? cur.visible : b.visible === true;
      if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', V, errors);
      const r = (await c.query('UPDATE portfolio_media SET alt = $1, role = $2, visible = $3 WHERE id = $4 RETURNING *', [JSON.stringify(alt), role, visible, cur.id])).rows[0];
      if (b.cover === true) {
        if (r.kind !== 'image') throw new HttpError(422, 'validation_failed', 'Շապիկ կարող է լինել միայն պատկերը։');
        await c.query('UPDATE portfolio_projects SET cover_media_id = $1, updated_at = now() WHERE id = $2', [r.id, r.project_id]);
      }
      await audit(c, ctx, 'portfolio', r.project_id, 'media.update', { mediaId: r.id, cover: b.cover === true || undefined });
      return r;
    });
    cache.clear('portfolio');
    sendJson(ctx.res, 200, { media: mediaOut(row) }, NO_STORE);
  });
  R('DELETE', `${A}/media/:id`, opt, async (ctx) => {
    const cur = await withTransaction(db, async (c) => {
      const r = await mediaById(c, ctx.params.id, true);
      await c.query('UPDATE portfolio_projects SET cover_media_id = NULL WHERE cover_media_id = $1', [r.id]);
      await c.query('DELETE FROM portfolio_media WHERE id = $1', [r.id]);
      await audit(c, ctx, 'portfolio', r.project_id, 'media.delete', { mediaId: r.id, url: r.url });
      return r;
    });
    if (cur.file_name) await store.remove(cur.file_name);
    cache.clear('portfolio');
    sendJson(ctx.res, 200, { ok: true }, NO_STORE);
  });

  // categories
  const saveCategory = async (ctx, id) => {
    const v = normalizeCategory(await readJson(ctx.req, 6000));
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    try {
      const row = await withTransaction(db, async (c) => {
        let r;
        if (id == null) {
          const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM portfolio_categories')).rows[0].p;
          r = (await c.query('INSERT INTO portfolio_categories (slug, i18n, active, position) VALUES ($1, $2, $3, $4) RETURNING *', [v.value.slug, JSON.stringify(v.value.i18n), v.value.active, pos])).rows[0];
        } else {
          r = (await c.query('UPDATE portfolio_categories SET slug = $1, i18n = $2, active = $3 WHERE id = $4 RETURNING *', [v.value.slug, JSON.stringify(v.value.i18n), v.value.active, idParam(id)])).rows[0];
          if (!r) throw new HttpError(404, 'not_found', NF);
        }
        await audit(c, ctx, 'portfolio_category', r.id, id == null ? 'create' : 'update', { slug: r.slug });
        return r;
      });
      cache.clear('portfolio');
      sendJson(ctx.res, id == null ? 201 : 200, { category: catOut(row) }, NO_STORE);
    } catch (e) {
      if (isUnique(e, 'slug')) throw new HttpError(422, 'validation_failed', V, { slug: 'Այս հասցեն արդեն օգտագործվում է։' });
      throw e;
    }
  };
  R('POST', `${A}/categories`, opt, (ctx) => saveCategory(ctx, null));
  R('PUT', `${A}/categories/:id`, opt, (ctx) => saveCategory(ctx, ctx.params.id));
  R('DELETE', `${A}/categories/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const r = (await c.query('SELECT * FROM portfolio_categories WHERE id = $1 FOR UPDATE', [idParam(ctx.params.id)])).rows[0];
      if (!r) throw new HttpError(404, 'not_found', NF);
      const used = (await c.query('SELECT COUNT(*)::int AS n FROM portfolio_projects WHERE category_id = $1', [r.id])).rows[0].n;
      if (used) throw new HttpError(409, 'in_use', `Կատեգորիան օգտագործվում է ${used} նախագծում։ Նախ փոխեք դրանց կատեգորիան կամ անջատեք կատեգորիան։`);
      await c.query('DELETE FROM portfolio_categories WHERE id = $1', [r.id]);
      await audit(c, ctx, 'portfolio_category', r.id, 'delete', { slug: r.slug });
    });
    cache.clear('portfolio');
    sendJson(ctx.res, 200, { ok: true }, NO_STORE);
  });
}
