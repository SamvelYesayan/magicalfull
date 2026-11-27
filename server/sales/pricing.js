// Pricing: service categories, services and packages, payment options, comparison features, page texts,
// scheduled price changes + price history, promotions + promo codes, and the server-side quote calculation used by
// the order form. Every amount a visitor sees or an order stores is computed here with shared/sales.js.
import { HttpError, sendJson, readJson } from '../http.js';
import { withTransaction, isUnique } from '../db.js';
import {
  normalizeService, normalizeOption, normalizePromotion, normalizeCategory, normI18n, normalizeCode, CODE_RE,
  priceOption, promotionStatus, promotionLive, ROLE_AREAS, line, isObj, LANGS,
} from '../../shared/sales.js';

const ROLES = ROLE_AREAS.pricing;
const V = 'Խնդրում ենք ուղղել նշված դաշտերը։';
const NF = 'Չի գտնվել։';
const AMOUNT_FIELDS = ['price', 'initial', 'monthly', 'maintenance', 'months'];

export const promoOut = (p) => ({
  id: p.id, i18n: p.i18n, type: p.type, value: Number(p.value), scope: p.scope, categoryIds: p.category_ids, serviceIds: p.service_ids, optionKinds: p.option_kinds,
  startsAt: p.starts_at, endsAt: p.ends_at, showCountdown: p.show_countdown, active: p.active, christmas: p.christmas, christmasBehavior: p.christmas_behavior,
  priority: p.priority, codeRequired: p.code_required, maxUses: p.max_uses, uses: p.uses, showOnHome: p.show_on_home, deactivatedReason: p.deactivated_reason,
  createdAt: p.created_at, updatedAt: p.updated_at, updatedBy: p.updated_by,
});
const optionOut = (o) => ({ id: o.id, serviceId: o.service_id, kind: o.kind, months: o.months, price: num(o.price), initial: num(o.initial), monthly: num(o.monthly), maintenance: num(o.maintenance), isFrom: o.is_from, isDefault: o.is_default, active: o.active, position: o.position, i18n: o.i18n });
const serviceOut = (s) => ({ id: s.id, slug: s.slug, categoryId: s.category_id, kind: s.kind, status: s.status, priceMode: s.price_mode, position: s.position, featured: s.featured, popular: s.popular, showOnHome: s.show_on_home, isAddon: s.is_addon, inComparison: s.in_comparison, allowQuote: s.allow_quote, i18n: s.i18n, compare: s.compare, addonIds: s.addon_ids, updatedAt: s.updated_at, updatedBy: s.updated_by });
const catOut = (c) => ({ id: c.id, slug: c.slug, i18n: c.i18n, position: c.position, active: c.active });
function num(v) { return v === null || v === undefined ? null : Number(v); }

export const SETTINGS_TEXT = {
  heroTag: { max: 60 }, heroTitle: { max: 160 }, heroText: { max: 400 }, chips: { max: 40, list: true, maxItems: 6 },
  advantagesTitle: { max: 80 }, advantages: { max: 200, list: true, maxItems: 10 }, conditions: { max: 600, multiline: true },
  tableNote: { max: 300 }, paymentNote: { max: 400 }, closingTitle: { max: 120 }, closingText: { max: 300 },
  orderTerms: { max: 6000, multiline: true }, privacy: { max: 6000, multiline: true },
};
const COMPARE_ROWS = ['price', 'payment', 'months', 'devDuration', 'maintenance', 'free'];

export function registerPricing(k) {
  const { R, db, cache, audit, guard, sessionFrom, NO_STORE, idParam } = k;

  // ---------- scheduled price changes + expired promotions (run every 30 s and before public reads) ----------
  let sweeping = null;
  async function sweep() {
    if (sweeping) return sweeping;
    sweeping = (async () => {
      let changed = false;
      try {
        await withTransaction(db, async (c) => {
          const due = (await c.query("SELECT s.*, o.service_id FROM price_schedules s JOIN payment_options o ON o.id = s.option_id WHERE s.status = 'pending' AND s.effective_at <= now() ORDER BY s.effective_at, s.id FOR UPDATE OF s SKIP LOCKED LIMIT 50")).rows;
          for (const s of due) {
            const cur = (await c.query('SELECT * FROM payment_options WHERE id = $1 FOR UPDATE', [s.option_id])).rows[0];
            const sets = [], args = [];
            for (const f of AMOUNT_FIELDS) if (Object.prototype.hasOwnProperty.call(s.changes, f)) {
              args.push(s.changes[f]); sets.push(`${f} = $${args.length}`);
              await c.query("INSERT INTO price_history (service_id, option_id, field, old_value, new_value, source, admin_name) VALUES ($1, $2, $3, $4, $5, 'schedule', $6)", [s.service_id, s.option_id, f, cur[f], s.changes[f], s.created_by]);
            }
            if (sets.length) { args.push(s.option_id); await c.query(`UPDATE payment_options SET ${sets.join(', ')}, updated_at = now() WHERE id = $${args.length}`, args); }
            await c.query("UPDATE price_schedules SET status = 'applied', applied_at = now() WHERE id = $1", [s.id]);
            await c.query("INSERT INTO sales_audit_log (admin_name, entity, entity_id, action, details) VALUES ('system', 'price_schedule', $1, 'apply', $2)", [s.id, JSON.stringify({ optionId: s.option_id, changes: s.changes })]);
            changed = true;
          }
          const ended = (await c.query("UPDATE promotions SET active = FALSE, deactivated_reason = 'expired', updated_at = now(), updated_by = 'system' WHERE active AND ends_at IS NOT NULL AND ends_at <= now() RETURNING id")).rows;
          for (const p of ended) await c.query("INSERT INTO sales_audit_log (admin_name, entity, entity_id, action) VALUES ('system', 'promotion', $1, 'expire')", [p.id]);
          if (ended.length) changed = true;
        });
      } catch (e) { console.error('[pricing] sweep failed:', e.code || e.message); }
      if (changed) cache.clear('pricing');
      return changed;
    })().finally(() => { sweeping = null; });
    return sweeping;
  }
  const timer = setInterval(() => { sweep(); }, 30_000); timer.unref();
  k.onClose(() => clearInterval(timer));

  // ---------- catalogue ----------
  async function loadCatalog({ includeDrafts = false } = {}) {
    return cache.get(includeDrafts ? 'pricing:all' : 'pricing:pub', async () => {
      await sweep();
      const [cats, svcs, opts, feats, settings, promos] = await Promise.all([
        db.query('SELECT * FROM service_categories ORDER BY position, id'),
        db.query(`SELECT * FROM services WHERE status ${includeDrafts ? "<> 'archived'" : "= 'published'"} ORDER BY position, id`),
        db.query('SELECT * FROM payment_options WHERE active ORDER BY position, id'),
        db.query('SELECT * FROM comparison_features ORDER BY position, id'),
        db.query('SELECT * FROM pricing_settings WHERE id'),
        db.query('SELECT * FROM promotions ORDER BY id'),
      ]);
      return { cats: cats.rows, svcs: svcs.rows, opts: opts.rows, feats: feats.rows, settings: settings.rows[0] || { i18n: {}, config: {} }, promos: promos.rows.map(promoOut) };
    }, 20_000);
  }

  /** What visitors receive for a service: hidden/contract/quote prices are never sent. */
  function publicService(s, opts, promos, ctx) {
    const svc = { id: s.id, categoryId: s.category_id, priceMode: s.price_mode };
    const hidePrices = ['contract', 'hidden', 'quote'].includes(s.price_mode);
    const options = opts.filter((o) => o.service_id === s.id).map((o) => {
      const base = { id: o.id, kind: o.kind, months: o.months, isFrom: o.is_from || s.price_mode === 'from', isDefault: o.is_default, i18n: o.i18n };
      if (hidePrices || o.kind === 'quote') return { ...base, pricing: null };
      return { ...base, pricing: priceOption(svc, optionOut(o), promos, ctx) };
    });
    return {
      id: s.id, slug: s.slug, categoryId: s.category_id, kind: s.kind, priceMode: s.price_mode, featured: s.featured, popular: s.popular, showOnHome: s.show_on_home,
      isAddon: s.is_addon, inComparison: s.in_comparison, allowQuote: s.allow_quote, i18n: s.i18n, compare: s.compare, addonIds: s.addon_ids, status: s.status, options,
    };
  }
  const publicPromo = (p, now, christmasActive) => ({ id: p.id, i18n: p.i18n, type: p.type, value: p.value, scope: p.scope, categoryIds: p.categoryIds, serviceIds: p.serviceIds, endsAt: p.endsAt, showCountdown: p.showCountdown, christmas: p.christmas, showOnHome: p.showOnHome, status: promotionStatus(p, now, { christmasActive }) });

  async function publicPricing({ includeDrafts = false } = {}) {
    const d = await loadCatalog({ includeDrafts });
    const now = Date.now(), christmasActive = await k.christmasActive();
    const ctx = { now, christmasActive };
    const usedCats = new Set(d.svcs.map((s) => s.category_id));
    return {
      serverTime: new Date(now).toISOString(), christmasActive,
      settings: { i18n: d.settings.i18n, compareRows: { ...Object.fromEntries(COMPARE_ROWS.map((r) => [r, true])), ...(d.settings.config?.compareRows || {}) } },
      categories: d.cats.filter((c) => c.active && usedCats.has(c.id)).map(catOut),
      services: d.svcs.filter((s) => d.cats.find((c) => c.id === s.category_id)?.active).map((s) => publicService(s, d.opts, d.promos, ctx)),
      features: d.feats.filter((f) => f.active).map((f) => ({ key: f.key, i18n: f.i18n })),
      // only promotions visitors can actually get right now (no code-only promotions, no scheduled/expired ones)
      promotions: d.promos.filter((p) => !p.codeRequired && promotionLive(p, now, { christmasActive })).map((p) => publicPromo(p, now, christmasActive)),
    };
  }
  k.pricing = { publicPricing, loadCatalog, sweep };

  const isPreview = async (ctx) => ctx.url.searchParams.get('preview') === '1' && !!(await sessionFrom(ctx.req));
  R('GET', '/api/pricing', {}, async (ctx) => {
    guard(ctx, 'pub-read', 600, 60_000);
    const preview = await isPreview(ctx);
    sendJson(ctx.res, 200, { preview, ...(await publicPricing({ includeDrafts: preview })) }, preview ? NO_STORE : { 'Cache-Control': 'no-cache' });
  });

  // ---------- server-side quote (order form summary, promo code check; the order endpoint recomputes) ----------
  /**
   * sel = { items: [{serviceId, optionId}], addons: [...], promoCode }. Reads fresh rows with client `c`
   * (inside the order transaction promotions/codes are locked). Throws 422 on an invalid selection.
   */
  async function computeSelection(c, sel, { lock = false } = {}) {
    const ids = [...sel.items, ...sel.addons].map((x) => x.serviceId);
    if (new Set(ids).size !== ids.length) throw new HttpError(422, 'validation_failed', V, { items: 'Նույն ծառայությունը ընտրված է մեկից ավելի անգամ։' });
    const svcs = (await c.query("SELECT s.*, sc.i18n AS cat_i18n, sc.active AS cat_active FROM services s JOIN service_categories sc ON sc.id = s.category_id WHERE s.id = ANY($1::int[]) AND s.status = 'published'", [ids])).rows;
    const opts = (await c.query('SELECT * FROM payment_options WHERE service_id = ANY($1::int[]) AND active ORDER BY position, id', [ids])).rows;
    const promos = (await c.query(`SELECT * FROM promotions WHERE active${lock ? ' ORDER BY id FOR UPDATE' : ''}`)).rows.map(promoOut);
    const now = Date.now(), christmasActive = await k.christmasActive();
    let code = null;
    if (sel.promoCode) {
      const r = (await c.query(`SELECT * FROM promo_codes WHERE code = $1${lock ? ' FOR UPDATE' : ''}`, [sel.promoCode])).rows[0];
      const ok = r && r.active && (!r.expires_at || Date.parse(r.expires_at) > now) && (r.max_uses == null || r.uses < r.max_uses);
      const promo = ok ? promos.find((p) => p.id === r.promotion_id) : null;
      code = { code: sel.promoCode, row: r, promotionId: promo && promotionLive(promo, now, { christmasActive }) ? promo.id : null };
    }
    const lines = [];
    const build = (x, role) => {
      const s = svcs.find((v) => v.id === x.serviceId);
      if (!s || !s.cat_active) throw new HttpError(422, 'validation_failed', V, { items: 'Ընտրված ծառայությունը հասանելի չէ։ Թարմացրեք էջը։' });
      if (role === 'addon') {
        if (!s.is_addon) throw new HttpError(422, 'validation_failed', V, { addons: 'Այս ծառայությունը չի կարող ավելացվել որպես լրացուցիչ։' });
        const main = svcs.find((v) => v.id === sel.items[0]?.serviceId);
        if (main?.addon_ids?.length && !main.addon_ids.includes(s.id)) throw new HttpError(422, 'validation_failed', V, { addons: 'Այս լրացուցիչ ծառայությունը հասանելի չէ ընտրված փաթեթի համար։' });
      }
      const own = opts.filter((o) => o.service_id === s.id);
      let o = x.optionId != null ? own.find((v) => v.id === x.optionId) : own.find((v) => v.is_default) || own[0];
      if (x.optionId != null && !o) throw new HttpError(422, 'validation_failed', V, { items: 'Ընտրված վճարման տարբերակը հասանելի չէ։ Թարմացրեք էջը։' });
      const quote = !o || o.kind === 'quote' || ['contract', 'hidden', 'quote'].includes(s.price_mode);
      const svc = { id: s.id, categoryId: s.category_id, priceMode: s.price_mode };
      const p = quote ? null : priceOption(svc, optionOut(o), promos, { now, christmasActive, codePromotionIds: code?.promotionId ? [code.promotionId] : [] });
      lines.push({
        role, serviceId: s.id, optionId: o?.id ?? null, serviceKind: s.kind, slug: s.slug, priceMode: s.price_mode,
        name: { hy: s.i18n?.hy?.name || s.slug, en: s.i18n?.en?.name || s.i18n?.hy?.name || s.slug }, category: { hy: s.cat_i18n?.hy?.name || '', en: s.cat_i18n?.en?.name || '' },
        optionKind: quote ? 'quote' : o.kind, optionLabel: o?.i18n || null, months: o?.months ?? null, isFrom: !!(o?.is_from || s.price_mode === 'from'),
        quote, original: p?.original || null, final: p?.final || null, saving: p?.saving || 0, percent: p?.percent || 0, promotion: p?.promotion || null,
        free: s.i18n?.hy?.free?.length ? { hy: s.i18n.hy.free, en: s.i18n.en?.free?.length ? s.i18n.en.free : s.i18n.hy.free } : null,
      });
    };
    sel.items.forEach((x) => build(x, 'main'));
    sel.addons.forEach((x) => build(x, 'addon'));
    const sum = (f) => { const v = lines.filter((l) => !l.quote && f(l) != null); return v.length ? v.reduce((a, l) => a + f(l), 0) : null; };
    const totals = {
      original: sum((l) => l.original.total), total: sum((l) => l.final.total),
      monthly: sum((l) => (l.final.kind === 'installment' || l.final.kind === 'subscription' ? l.final.monthly : l.final.kind === 'dev_maintenance' ? l.final.maintenance : null)),
      upfront: sum((l) => (l.final.kind === 'one_time' || l.final.kind === 'dev_maintenance' ? l.final.price : l.final.kind === 'installment' && l.final.initial ? l.final.initial : null)),
      monthlySaving: sum((l) => (l.final.kind === 'subscription' && l.final.total == null ? l.saving : null)) || 0,
    };
    totals.discount = totals.original != null && totals.total != null ? totals.original - totals.total : 0;
    totals.quoteRequested = lines.some((l) => l.quote);
    const usedPromos = [...new Set(lines.map((l) => l.promotion?.id).filter(Boolean))];
    const codeStatus = !code ? null : !code.promotionId ? 'invalid' : usedPromos.includes(code.promotionId) ? 'applied' : 'not_applicable';
    return { lines, totals, code: code ? { code: code.code, status: codeStatus, codeId: code.row?.id ?? null, promotionId: code.promotionId } : null, usedPromos, now, christmasActive };
  }
  k.pricing.computeSelection = computeSelection;

  R('POST', '/api/pricing/quote', {}, async (ctx) => {
    guard(ctx, 'quote', 120, 10 * 60_000);
    const b = await readJson(ctx.req, 4000);
    const sel = {
      items: (Array.isArray(b.items) ? b.items : []).slice(0, 1).map((x) => ({ serviceId: Number(x?.serviceId), optionId: x?.optionId == null ? null : Number(x.optionId) })),
      addons: (Array.isArray(b.addons) ? b.addons : []).slice(0, 10).map((x) => ({ serviceId: Number(x?.serviceId), optionId: x?.optionId == null ? null : Number(x.optionId) })),
      promoCode: normalizeCode(b.promoCode),
    };
    if (!sel.items.length || [...sel.items, ...sel.addons].some((x) => !Number.isInteger(x.serviceId) || (x.optionId != null && !Number.isInteger(x.optionId)))) throw new HttpError(422, 'validation_failed', V, { items: 'Ընտրեք ծառայությունը։' });
    if (sel.promoCode && !CODE_RE.test(sel.promoCode)) sel.promoCode = 'INVALID-CODE';
    if (sel.promoCode) guard(ctx, 'promo-code', 30, 10 * 60_000); // slows down code guessing
    const q = await computeSelection(db, sel);
    sendJson(ctx.res, 200, { lines: q.lines, totals: q.totals, code: q.code ? { code: q.code.code, status: q.code.status } : null, serverTime: new Date(q.now).toISOString() }, NO_STORE);
  });

  // ---------- admin ----------
  const A = '/api/admin/pricing';
  const opt = { auth: true, roles: ROLES };

  R('GET', A, opt, async (ctx) => {
    await sweep();
    const [cats, svcs, opts, feats, settings, promos, codes, schedules] = await Promise.all([
      db.query('SELECT * FROM service_categories ORDER BY position, id'),
      db.query('SELECT * FROM services ORDER BY position, id'),
      db.query('SELECT * FROM payment_options ORDER BY position, id'),
      db.query('SELECT * FROM comparison_features ORDER BY position, id'),
      db.query('SELECT * FROM pricing_settings WHERE id'),
      db.query('SELECT * FROM promotions ORDER BY id DESC'),
      db.query('SELECT * FROM promo_codes ORDER BY id'),
      db.query("SELECT * FROM price_schedules WHERE status = 'pending' ORDER BY effective_at"),
    ]);
    const christmasActive = await k.christmasActive();
    const now = Date.now();
    const discounted = await db.query("SELECT (snapshot->'totals'->>'discount')::bigint AS d, snapshot->'lines' AS lines FROM orders WHERE snapshot ? 'lines'");
    const promoStats = new Map();
    for (const r of discounted.rows) for (const l of r.lines || []) if (l.promotion?.id) { const s = promoStats.get(l.promotion.id) || { orders: 0, saving: 0 }; s.orders++; s.saving += Number(l.saving || 0); promoStats.set(l.promotion.id, s); }
    sendJson(ctx.res, 200, {
      christmasActive, serverTime: new Date(now).toISOString(),
      categories: cats.rows.map(catOut), services: svcs.rows.map(serviceOut), options: opts.rows.map(optionOut),
      features: feats.rows.map((f) => ({ id: f.id, key: f.key, i18n: f.i18n, position: f.position, active: f.active })),
      settings: { i18n: settings.rows[0]?.i18n || {}, config: settings.rows[0]?.config || {}, updatedAt: settings.rows[0]?.updated_at, updatedBy: settings.rows[0]?.updated_by },
      promotions: promos.rows.map((p) => { const o = promoOut(p); return { ...o, status: promotionStatus(o, now, { christmasActive }), stats: promoStats.get(o.id) || { orders: 0, saving: 0 }, codes: codes.rows.filter((c) => c.promotion_id === p.id).map((c) => ({ id: c.id, code: c.code, maxUses: c.max_uses, uses: c.uses, active: c.active, expiresAt: c.expires_at })) }; }),
      schedules: schedules.rows.map((s) => ({ id: s.id, optionId: s.option_id, effectiveAt: s.effective_at, changes: s.changes, note: s.note, createdBy: s.created_by, createdAt: s.created_at })),
    }, NO_STORE);
  });

  const svcById = async (c, id, lock = false) => {
    const r = (await c.query(`SELECT * FROM services WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [idParam(id)])).rows[0];
    if (!r) throw new HttpError(404, 'not_found', NF);
    return r;
  };
  const done = (ctx, status, body) => { cache.clear('pricing'); sendJson(ctx.res, status, body, NO_STORE); };

  const saveService = async (ctx, id) => {
    const v = normalizeService(await readJson(ctx.req, 80_000));
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    const x = v.value;
    try {
      const row = await withTransaction(db, async (c) => {
        if (!(await c.query('SELECT 1 FROM service_categories WHERE id = $1', [x.categoryId])).rows.length) throw new HttpError(422, 'validation_failed', V, { categoryId: 'Կատեգորիան չի գտնվել։' });
        const vals = [x.slug, x.categoryId, x.kind, x.priceMode, x.featured, x.popular, x.showOnHome, x.isAddon, x.inComparison, x.allowQuote, JSON.stringify(x.i18n), JSON.stringify(x.compare), x.addonIds, ctx.session.username];
        let r;
        if (id == null) {
          const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM services')).rows[0].p;
          r = (await c.query(`INSERT INTO services (slug, category_id, kind, price_mode, featured, popular, show_on_home, is_addon, in_comparison, allow_quote, i18n, compare, addon_ids, updated_by, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`, [...vals, pos])).rows[0];
        } else {
          const cur = await svcById(c, id, true);
          r = (await c.query(`UPDATE services SET slug=$1, category_id=$2, kind=$3, price_mode=$4, featured=$5, popular=$6, show_on_home=$7, is_addon=$8, in_comparison=$9, allow_quote=$10, i18n=$11, compare=$12, addon_ids=$13, updated_by=$14, updated_at=now() WHERE id=$15 RETURNING *`, [...vals, cur.id])).rows[0];
        }
        await audit(c, ctx, 'service', r.id, id == null ? 'create' : 'update', { slug: r.slug });
        return r;
      });
      done(ctx, id == null ? 201 : 200, { service: serviceOut(row) });
    } catch (e) {
      if (isUnique(e, 'slug')) throw new HttpError(422, 'validation_failed', V, { slug: 'Այս հասցեն (slug) արդեն օգտագործվում է։' });
      throw e;
    }
  };
  R('POST', `${A}/services`, opt, (ctx) => saveService(ctx, null));
  R('PUT', `${A}/services/:id`, opt, (ctx) => saveService(ctx, ctx.params.id));
  R('POST', `${A}/services/:id/status`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 500);
    if (!['draft', 'published', 'archived'].includes(b.status)) throw new HttpError(422, 'validation_failed', V, { status: 'Անվավեր կարգավիճակ։' });
    const row = await withTransaction(db, async (c) => {
      const cur = await svcById(c, ctx.params.id, true);
      const r = (await c.query('UPDATE services SET status = $1, updated_at = now(), updated_by = $2 WHERE id = $3 RETURNING *', [b.status, ctx.session.username, cur.id])).rows[0];
      await audit(c, ctx, 'service', cur.id, 'status', { from: cur.status, to: b.status });
      return r;
    });
    done(ctx, 200, { service: serviceOut(row) });
  });
  R('DELETE', `${A}/services/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const cur = await svcById(c, ctx.params.id, true);
      if (cur.status !== 'archived') throw new HttpError(409, 'not_archived', 'Նախ արխիվացրեք ծառայությունը, ապա ջնջեք։');
      const used = (await c.query('SELECT COUNT(*)::int AS n FROM order_items WHERE service_id = $1', [cur.id])).rows[0].n;
      if (used) throw new HttpError(409, 'in_use', `Ծառայությունը առկա է ${used} պատվերում, ուստի այն չի ջնջվում (միայն արխիվացվում է)՝ պատմությունը պահպանելու համար։`);
      await c.query('DELETE FROM services WHERE id = $1', [cur.id]);
      await audit(c, ctx, 'service', cur.id, 'delete', { slug: cur.slug, name: cur.i18n?.hy?.name });
    });
    done(ctx, 200, { ok: true });
  });

  const reorder = (table, entity, scope) => async (ctx) => {
    const b = await readJson(ctx.req, 40_000);
    const ids = Array.isArray(b.ids) ? b.ids : null;
    await withTransaction(db, async (c) => {
      const [sql, args] = scope ? scope(ctx) : ['', []];
      const all = (await c.query(`SELECT id FROM ${table} ${sql} ORDER BY id FOR UPDATE`, args)).rows.map((r) => r.id);
      if (!ids || ids.length !== all.length || new Set(ids).size !== ids.length || !ids.every((x) => all.includes(x))) throw new HttpError(422, 'validation_failed', 'Հերթականությունը պետք է ներառի բոլոր տարրերը մեկական անգամ։');
      for (let i = 0; i < ids.length; i++) await c.query(`UPDATE ${table} SET position = $1 WHERE id = $2`, [i + 1, ids[i]]);
      await audit(c, ctx, entity, null, 'reorder', { ids });
    });
    done(ctx, 200, { ok: true });
  };
  R('PUT', `${A}/services-order`, opt, reorder('services', 'service'));
  R('PUT', `${A}/categories-order`, opt, reorder('service_categories', 'service_category'));
  R('PUT', `${A}/features-order`, opt, reorder('comparison_features', 'comparison_feature'));
  R('PUT', `${A}/services/:id/options-order`, opt, reorder('payment_options', 'payment_option', (ctx) => ['WHERE service_id = $1', [idParam(ctx.params.id)]]));

  // payment options (every amount change is written to price_history)
  const history = async (c, ctx, serviceId, optionId, before, after, source = 'manual') => {
    for (const f of AMOUNT_FIELDS) {
      const a = before ? num(before[f]) : null, b = after ? num(after[f]) : null;
      if (a !== b) await c.query('INSERT INTO price_history (service_id, option_id, field, old_value, new_value, source, admin_name) VALUES ($1,$2,$3,$4,$5,$6,$7)', [serviceId, optionId, f, a, b, source, ctx.session.username]);
    }
  };
  const saveOption = async (ctx, serviceId, optionId) => {
    const v = normalizeOption(await readJson(ctx.req, 8000));
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    const x = v.value;
    const row = await withTransaction(db, async (c) => {
      let r;
      const vals = [x.kind, x.months, x.price, x.initial, x.monthly, x.maintenance, x.isFrom, x.isDefault, x.active, JSON.stringify(x.i18n)];
      if (optionId == null) {
        const s = await svcById(c, serviceId, true);
        const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM payment_options WHERE service_id = $1', [s.id])).rows[0].p;
        r = (await c.query('INSERT INTO payment_options (kind, months, price, initial, monthly, maintenance, is_from, is_default, active, i18n, service_id, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *', [...vals, s.id, pos])).rows[0];
        await history(c, ctx, s.id, r.id, null, r);
      } else {
        const cur = (await c.query('SELECT * FROM payment_options WHERE id = $1 FOR UPDATE', [idParam(optionId)])).rows[0];
        if (!cur) throw new HttpError(404, 'not_found', NF);
        r = (await c.query('UPDATE payment_options SET kind=$1, months=$2, price=$3, initial=$4, monthly=$5, maintenance=$6, is_from=$7, is_default=$8, active=$9, i18n=$10, updated_at=now() WHERE id=$11 RETURNING *', [...vals, cur.id])).rows[0];
        await history(c, ctx, cur.service_id, cur.id, cur, r);
      }
      if (r.is_default) await c.query('UPDATE payment_options SET is_default = FALSE WHERE service_id = $1 AND id <> $2', [r.service_id, r.id]);
      await c.query('UPDATE services SET updated_at = now(), updated_by = $1 WHERE id = $2', [ctx.session.username, r.service_id]);
      await audit(c, ctx, 'payment_option', r.id, optionId == null ? 'create' : 'update', { serviceId: r.service_id, kind: r.kind });
      return r;
    });
    done(ctx, optionId == null ? 201 : 200, { option: optionOut(row) });
  };
  R('POST', `${A}/services/:id/options`, opt, (ctx) => saveOption(ctx, ctx.params.id, null));
  R('PUT', `${A}/options/:id`, opt, (ctx) => saveOption(ctx, null, ctx.params.id));
  R('DELETE', `${A}/options/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT * FROM payment_options WHERE id = $1 FOR UPDATE', [idParam(ctx.params.id)])).rows[0];
      if (!cur) throw new HttpError(404, 'not_found', NF);
      await history(c, ctx, cur.service_id, cur.id, cur, null, 'delete');
      await c.query('DELETE FROM payment_options WHERE id = $1', [cur.id]);
      await audit(c, ctx, 'payment_option', cur.id, 'delete', { serviceId: cur.service_id });
    });
    done(ctx, 200, { ok: true });
  });

  // scheduled price changes
  R('POST', `${A}/options/:id/schedules`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 4000);
    const errors = {};
    const t = Date.parse(b.effectiveAt);
    if (!Number.isFinite(t) || t <= Date.now()) errors.effectiveAt = 'Նշեք ապագա ամսաթիվ և ժամ։';
    const changes = {};
    for (const f of AMOUNT_FIELDS) if (isObj(b.changes) && b.changes[f] !== undefined && b.changes[f] !== '') {
      const n = b.changes[f] === null ? null : Number(b.changes[f]);
      if (n !== null && (!Number.isInteger(n) || n < 0 || n > (f === 'months' ? 120 : 1e9) || (f === 'months' && n < 1))) errors[`changes.${f}`] = 'Անվավեր արժեք։'; else changes[f] = n;
    }
    if (!Object.keys(changes).length) errors.changes = 'Նշեք առնվազն մեկ նոր արժեք։';
    if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', V, errors);
    const row = await withTransaction(db, async (c) => {
      const o = (await c.query('SELECT * FROM payment_options WHERE id = $1', [idParam(ctx.params.id)])).rows[0];
      if (!o) throw new HttpError(404, 'not_found', NF);
      const r = (await c.query('INSERT INTO price_schedules (option_id, effective_at, changes, note, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *', [o.id, new Date(t).toISOString(), JSON.stringify(changes), line(b.note, 300), ctx.session.username])).rows[0];
      await audit(c, ctx, 'price_schedule', r.id, 'create', { optionId: o.id, effectiveAt: r.effective_at, changes });
      return r;
    });
    done(ctx, 201, { schedule: { id: row.id, optionId: row.option_id, effectiveAt: row.effective_at, changes: row.changes, note: row.note } });
  });
  R('DELETE', `${A}/schedules/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const r = (await c.query("UPDATE price_schedules SET status = 'cancelled' WHERE id = $1 AND status = 'pending' RETURNING *", [idParam(ctx.params.id)])).rows[0];
      if (!r) throw new HttpError(404, 'not_found', 'Պլանավորված փոփոխությունը չի գտնվել կամ արդեն կիրառվել է։');
      await audit(c, ctx, 'price_schedule', r.id, 'cancel', { optionId: r.option_id });
    });
    done(ctx, 200, { ok: true });
  });
  R('GET', `${A}/services/:id/history`, opt, async (ctx) => {
    const id = idParam(ctx.params.id);
    const [h, s] = await Promise.all([
      db.query('SELECT * FROM price_history WHERE service_id = $1 ORDER BY id DESC LIMIT 300', [id]),
      db.query('SELECT s.*, o.service_id FROM price_schedules s JOIN payment_options o ON o.id = s.option_id WHERE o.service_id = $1 ORDER BY s.id DESC LIMIT 100', [id]),
    ]);
    sendJson(ctx.res, 200, {
      history: h.rows.map((r) => ({ id: r.id, optionId: r.option_id, field: r.field, oldValue: num(r.old_value), newValue: num(r.new_value), source: r.source, adminName: r.admin_name, createdAt: r.created_at })),
      schedules: s.rows.map((r) => ({ id: r.id, optionId: r.option_id, effectiveAt: r.effective_at, changes: r.changes, status: r.status, note: r.note, createdBy: r.created_by, appliedAt: r.applied_at })),
    }, NO_STORE);
  });

  // categories + comparison features + page texts
  const saveCat = async (ctx, id) => {
    const v = normalizeCategory(await readJson(ctx.req, 6000));
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    try {
      const row = await withTransaction(db, async (c) => {
        let r;
        if (id == null) {
          const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM service_categories')).rows[0].p;
          r = (await c.query('INSERT INTO service_categories (slug, i18n, active, position) VALUES ($1,$2,$3,$4) RETURNING *', [v.value.slug, JSON.stringify(v.value.i18n), v.value.active, pos])).rows[0];
        } else {
          r = (await c.query('UPDATE service_categories SET slug=$1, i18n=$2, active=$3 WHERE id=$4 RETURNING *', [v.value.slug, JSON.stringify(v.value.i18n), v.value.active, idParam(id)])).rows[0];
          if (!r) throw new HttpError(404, 'not_found', NF);
        }
        await audit(c, ctx, 'service_category', r.id, id == null ? 'create' : 'update', { slug: r.slug });
        return r;
      });
      done(ctx, id == null ? 201 : 200, { category: catOut(row) });
    } catch (e) {
      if (isUnique(e, 'slug')) throw new HttpError(422, 'validation_failed', V, { slug: 'Այս հասցեն արդեն օգտագործվում է։' });
      throw e;
    }
  };
  R('POST', `${A}/categories`, opt, (ctx) => saveCat(ctx, null));
  R('PUT', `${A}/categories/:id`, opt, (ctx) => saveCat(ctx, ctx.params.id));
  R('DELETE', `${A}/categories/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const r = (await c.query('SELECT * FROM service_categories WHERE id = $1 FOR UPDATE', [idParam(ctx.params.id)])).rows[0];
      if (!r) throw new HttpError(404, 'not_found', NF);
      const n = (await c.query('SELECT COUNT(*)::int AS n FROM services WHERE category_id = $1', [r.id])).rows[0].n;
      if (n) throw new HttpError(409, 'in_use', `Կատեգորիայում կա ${n} ծառայություն։ Նախ տեղափոխեք կամ ջնջեք դրանք։`);
      await c.query('DELETE FROM service_categories WHERE id = $1', [r.id]);
      await audit(c, ctx, 'service_category', r.id, 'delete', { slug: r.slug });
    });
    done(ctx, 200, { ok: true });
  });

  const saveFeature = async (ctx, id) => {
    const b = await readJson(ctx.req, 3000);
    const errors = {};
    const key = line(b.key, 40).toLowerCase();
    if (!/^[a-z0-9_-]{1,40}$/.test(key)) errors.key = 'Միայն լատինատառ փոքրատառեր, թվեր, գծիկ։';
    const i18n = normI18n(b.i18n, { label: { max: 80, required: true } }, errors);
    if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', V, errors);
    try {
      const row = await withTransaction(db, async (c) => {
        let r;
        if (id == null) {
          const pos = (await c.query('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM comparison_features')).rows[0].p;
          r = (await c.query('INSERT INTO comparison_features (key, i18n, active, position) VALUES ($1,$2,$3,$4) RETURNING *', [key, JSON.stringify(i18n), b.active !== false, pos])).rows[0];
        } else {
          r = (await c.query('UPDATE comparison_features SET key=$1, i18n=$2, active=$3 WHERE id=$4 RETURNING *', [key, JSON.stringify(i18n), b.active !== false, idParam(id)])).rows[0];
          if (!r) throw new HttpError(404, 'not_found', NF);
        }
        await audit(c, ctx, 'comparison_feature', r.id, id == null ? 'create' : 'update', { key });
        return r;
      });
      done(ctx, id == null ? 201 : 200, { feature: { id: row.id, key: row.key, i18n: row.i18n, active: row.active, position: row.position } });
    } catch (e) {
      if (isUnique(e, 'key')) throw new HttpError(422, 'validation_failed', V, { key: 'Այս բանալին արդեն կա։' });
      throw e;
    }
  };
  R('POST', `${A}/features`, opt, (ctx) => saveFeature(ctx, null));
  R('PUT', `${A}/features/:id`, opt, (ctx) => saveFeature(ctx, ctx.params.id));
  R('DELETE', `${A}/features/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const r = (await c.query('DELETE FROM comparison_features WHERE id = $1 RETURNING *', [idParam(ctx.params.id)])).rows[0];
      if (!r) throw new HttpError(404, 'not_found', NF);
      await audit(c, ctx, 'comparison_feature', r.id, 'delete', { key: r.key });
    });
    done(ctx, 200, { ok: true });
  });

  R('PUT', `${A}/settings`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 60_000);
    const errors = {};
    const i18n = normI18n(b.i18n, SETTINGS_TEXT, errors);
    const compareRows = Object.fromEntries(COMPARE_ROWS.map((r) => [r, b.config?.compareRows?.[r] !== false]));
    if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', V, errors);
    await withTransaction(db, async (c) => {
      await c.query("INSERT INTO pricing_settings (id, i18n, config, updated_by, updated_at) VALUES (TRUE, $1, $2, $3, now()) ON CONFLICT (id) DO UPDATE SET i18n = EXCLUDED.i18n, config = EXCLUDED.config, updated_by = EXCLUDED.updated_by, updated_at = now()", [JSON.stringify(i18n), JSON.stringify({ compareRows }), ctx.session.username]);
      await audit(c, ctx, 'pricing_settings', null, 'update', {});
    });
    done(ctx, 200, { ok: true });
  });

  // promotions + codes
  const checkScopeIds = async (c, x) => {
    if (x.scope === 'category' && (await c.query('SELECT COUNT(*)::int AS n FROM service_categories WHERE id = ANY($1::int[])', [x.categoryIds])).rows[0].n !== x.categoryIds.length) throw new HttpError(422, 'validation_failed', V, { categoryIds: 'Կատեգորիաներից մեկը չի գտնվել։' });
    if (x.scope === 'service' && (await c.query('SELECT COUNT(*)::int AS n FROM services WHERE id = ANY($1::int[])', [x.serviceIds])).rows[0].n !== x.serviceIds.length) throw new HttpError(422, 'validation_failed', V, { serviceIds: 'Ծառայություններից մեկը չի գտնվել։' });
  };
  const savePromo = async (ctx, id) => {
    const v = normalizePromotion(await readJson(ctx.req, 20_000));
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    const x = v.value;
    if (x.scope !== 'category') x.categoryIds = [];
    if (x.scope !== 'service') x.serviceIds = [];
    const row = await withTransaction(db, async (c) => {
      await checkScopeIds(c, x);
      const vals = [JSON.stringify(x.i18n), x.type, x.value, x.scope, x.categoryIds, x.serviceIds, x.optionKinds, x.startsAt, x.endsAt, x.showCountdown, x.active, x.christmas, x.christmasBehavior, x.priority, x.codeRequired, x.maxUses, x.showOnHome, ctx.session.username];
      let r;
      if (id == null) {
        r = (await c.query(`INSERT INTO promotions (i18n, type, value, scope, category_ids, service_ids, option_kinds, starts_at, ends_at, show_countdown, active, christmas, christmas_behavior, priority, code_required, max_uses, show_on_home, updated_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`, vals)).rows[0];
      } else {
        const cur = (await c.query('SELECT * FROM promotions WHERE id = $1 FOR UPDATE', [idParam(id)])).rows[0];
        if (!cur) throw new HttpError(404, 'not_found', NF);
        r = (await c.query(`UPDATE promotions SET i18n=$1, type=$2, value=$3, scope=$4, category_ids=$5, service_ids=$6, option_kinds=$7, starts_at=$8, ends_at=$9, show_countdown=$10, active=$11, christmas=$12, christmas_behavior=$13, priority=$14, code_required=$15, max_uses=$16, show_on_home=$17, updated_by=$18, updated_at=now(), deactivated_reason = CASE WHEN $11 THEN NULL ELSE deactivated_reason END WHERE id=$19 RETURNING *`, [...vals, cur.id])).rows[0];
      }
      await audit(c, ctx, 'promotion', r.id, id == null ? 'create' : 'update', { type: r.type, value: Number(r.value), active: r.active });
      return r;
    });
    done(ctx, id == null ? 201 : 200, { promotion: promoOut(row) });
  };
  R('POST', `${A}/promotions`, opt, (ctx) => savePromo(ctx, null));
  R('PUT', `${A}/promotions/:id`, opt, (ctx) => savePromo(ctx, ctx.params.id));
  R('POST', `${A}/promotions/:id/active`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 300);
    if (typeof b.active !== 'boolean') throw new HttpError(422, 'validation_failed', V, { active: 'Անվավեր արժեք։' });
    const row = await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT * FROM promotions WHERE id = $1 FOR UPDATE', [idParam(ctx.params.id)])).rows[0];
      if (!cur) throw new HttpError(404, 'not_found', NF);
      if (b.active && cur.ends_at && Date.parse(cur.ends_at) <= Date.now()) throw new HttpError(422, 'validation_failed', 'Առաջարկի ավարտի ամսաթիվն անցել է։ Նախ փոխեք ավարտի ամսաթիվը։');
      const r = (await c.query('UPDATE promotions SET active = $1, deactivated_reason = NULL, updated_at = now(), updated_by = $2 WHERE id = $3 RETURNING *', [b.active, ctx.session.username, cur.id])).rows[0];
      await audit(c, ctx, 'promotion', cur.id, b.active ? 'activate' : 'deactivate');
      return r;
    });
    done(ctx, 200, { promotion: promoOut(row) });
  });
  R('DELETE', `${A}/promotions/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT * FROM promotions WHERE id = $1 FOR UPDATE', [idParam(ctx.params.id)])).rows[0];
      if (!cur) throw new HttpError(404, 'not_found', NF);
      if (cur.uses > 0) throw new HttpError(409, 'in_use', 'Առաջարկն օգտագործվել է պատվերներում, ուստի այն չի ջնջվում։ Անջատեք այն։');
      await c.query('DELETE FROM promotions WHERE id = $1', [cur.id]);
      await audit(c, ctx, 'promotion', cur.id, 'delete', { name: cur.i18n?.hy?.name });
    });
    done(ctx, 200, { ok: true });
  });
  R('POST', `${A}/promotions/:id/codes`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 1000);
    const code = normalizeCode(b.code);
    const errors = {};
    if (!CODE_RE.test(code)) errors.code = '3-40 նիշ՝ լատինատառ մեծատառեր, թվեր, _ կամ -։';
    const maxUses = b.maxUses === '' || b.maxUses == null ? null : Number(b.maxUses);
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) errors.maxUses = 'Դրական ամբողջ թիվ կամ դատարկ։';
    const exp = b.expiresAt ? Date.parse(b.expiresAt) : null;
    if (b.expiresAt && !Number.isFinite(exp)) errors.expiresAt = 'Անվավեր ամսաթիվ։';
    if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', V, errors);
    try {
      const row = await withTransaction(db, async (c) => {
        const p = (await c.query('SELECT id FROM promotions WHERE id = $1', [idParam(ctx.params.id)])).rows[0];
        if (!p) throw new HttpError(404, 'not_found', NF);
        const r = (await c.query('INSERT INTO promo_codes (promotion_id, code, max_uses, expires_at) VALUES ($1,$2,$3,$4) RETURNING *', [p.id, code, maxUses, exp ? new Date(exp).toISOString() : null])).rows[0];
        await audit(c, ctx, 'promo_code', r.id, 'create', { promotionId: p.id, code });
        return r;
      });
      done(ctx, 201, { code: { id: row.id, code: row.code, maxUses: row.max_uses, uses: row.uses, active: row.active, expiresAt: row.expires_at } });
    } catch (e) {
      if (isUnique(e, 'code')) throw new HttpError(422, 'validation_failed', V, { code: 'Այս կոդն արդեն գոյություն ունի։' });
      throw e;
    }
  });
  R('PATCH', `${A}/codes/:id`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 300);
    if (typeof b.active !== 'boolean') throw new HttpError(422, 'validation_failed', V, { active: 'Անվավեր արժեք։' });
    await withTransaction(db, async (c) => {
      const r = (await c.query('UPDATE promo_codes SET active = $1 WHERE id = $2 RETURNING *', [b.active, idParam(ctx.params.id)])).rows[0];
      if (!r) throw new HttpError(404, 'not_found', NF);
      await audit(c, ctx, 'promo_code', r.id, b.active ? 'activate' : 'deactivate', { code: r.code });
    });
    done(ctx, 200, { ok: true });
  });
  R('DELETE', `${A}/codes/:id`, opt, async (ctx) => {
    await withTransaction(db, async (c) => {
      const r = (await c.query('SELECT * FROM promo_codes WHERE id = $1 FOR UPDATE', [idParam(ctx.params.id)])).rows[0];
      if (!r) throw new HttpError(404, 'not_found', NF);
      if (r.uses > 0) throw new HttpError(409, 'in_use', 'Կոդն արդեն օգտագործվել է։ Անջատեք այն։');
      await c.query('DELETE FROM promo_codes WHERE id = $1', [r.id]);
      await audit(c, ctx, 'promo_code', r.id, 'delete', { code: r.code });
    });
    done(ctx, 200, { ok: true });
  });
}

export { LANGS };
