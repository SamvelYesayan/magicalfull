// Sales analytics (computed from database rows only), page-view counters, and the admin team (users + roles).
import { HttpError, sendJson, readJson } from '../http.js';
import { withTransaction, isUnique } from '../db.js';
import { hashPassword } from '../security.js';
import { ROLE_AREAS, ADMIN_ROLES, CONFIRMED_STATUSES, line } from '../../shared/sales.js';

const PAGES = new Set(['home', 'portfolio', 'project', 'pricing', 'order']);
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse/i;
const num = (v) => (v === null || v === undefined ? 0 : Number(v));

export function registerAnalytics(k) {
  const { R, db, audit, guard, NO_STORE, idParam } = k;

  // ---------- page views (aggregated per day; no personal data, no cookies) ----------
  R('POST', '/api/track', {}, async (ctx) => {
    guard(ctx, 'track-view', 60, 10 * 60_000);
    const b = await readJson(ctx.req, 500);
    if (!PAGES.has(b.page) || BOT.test(String(ctx.req.headers['user-agent'] || ''))) return sendJson(ctx.res, 202, { ok: true });
    let key = '';
    if (b.page === 'project') {
      key = String(b.key || '').slice(0, 80);
      const r = await db.query("UPDATE portfolio_projects SET views = views + 1 WHERE slug = $1 AND status = 'published' RETURNING id", [key]);
      if (!r.rows.length) return sendJson(ctx.res, 202, { ok: true });
    }
    await db.query("INSERT INTO page_views (day, page, key, views) VALUES ((now() AT TIME ZONE 'Asia/Yerevan')::date, $1, $2, 1) ON CONFLICT (day, page, key) DO UPDATE SET views = page_views.views + 1", [b.page, key]);
    sendJson(ctx.res, 202, { ok: true });
  });

  // ---------- analytics ----------
  R('GET', '/api/admin/analytics', { auth: true, roles: ROLE_AREAS.analytics }, async (ctx) => {
    const q = ctx.url.searchParams;
    const iso = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : null);
    const to = iso(q.get('to')) || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Yerevan' }).format(new Date());
    const from = iso(q.get('from')) || (() => { const d = new Date(to + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 11); d.setUTCDate(1); return d.toISOString().slice(0, 10); })();
    const range = `o.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Yerevan') AND o.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Yerevan')`;
    const args = [from, to];
    const [counts, money, received, services, monthly, views, topProjects, schedule] = await Promise.all([
      db.query(`SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'new')::int AS new,
          COUNT(*) FILTER (WHERE status = ANY($3::text[]))::int AS confirmed,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
          COUNT(*) FILTER (WHERE status NOT IN ('completed', 'cancelled') AND status <> ALL($3::text[]))::int AS open,
          COUNT(*) FILTER (WHERE quote_requested)::int AS quotes
        FROM orders o WHERE ${range}`, [...args, CONFIRMED_STATUSES]),
      db.query(`SELECT
          COALESCE(SUM(est_total) FILTER (WHERE status <> 'cancelled'), 0) AS estimated,
          COALESCE(SUM(est_monthly) FILTER (WHERE status <> 'cancelled'), 0) AS estimated_monthly,
          COALESCE(SUM(agreed_total) FILTER (WHERE status = ANY($3::text[])), 0) AS confirmed,
          COUNT(*) FILTER (WHERE status = ANY($3::text[]) AND agreed_total IS NULL)::int AS confirmed_without_price,
          COALESCE(SUM(est_discount), 0) AS discounts_submitted,
          COALESCE(SUM(agreed_discount), 0) AS discounts_individual
        FROM orders o WHERE ${range}`, [...args, CONFIRMED_STATUSES]),
      db.query(`SELECT COALESCE(SUM(p.paid_amount), 0) AS received, COUNT(*)::int AS payments
        FROM order_payments p WHERE p.paid_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Yerevan') AND p.paid_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Yerevan')`, args),
      db.query(`SELECT i.service_kind AS kind, i.role, i.name, COUNT(*)::int AS orders, COALESCE(SUM((i.final->>'total')::bigint), 0) AS value
        FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${range} AND o.status <> 'cancelled' GROUP BY 1, 2, 3 ORDER BY orders DESC, name LIMIT 60`, args),
      db.query(`SELECT to_char(date_trunc('month', o.created_at AT TIME ZONE 'Asia/Yerevan'), 'YYYY-MM') AS month,
          COUNT(*)::int AS orders, COUNT(*) FILTER (WHERE status = ANY($3::text[]))::int AS confirmed,
          COALESCE(SUM(est_total) FILTER (WHERE status <> 'cancelled'), 0) AS estimated, COALESCE(SUM(agreed_total) FILTER (WHERE status = ANY($3::text[])), 0) AS confirmed_value
        FROM orders o WHERE ${range} GROUP BY 1 ORDER BY 1`, [...args, CONFIRMED_STATUSES]),
      db.query('SELECT page, COALESCE(SUM(views), 0)::int AS views FROM page_views WHERE day BETWEEN $1::date AND $2::date GROUP BY page', args),
      db.query(`SELECT v.key AS slug, SUM(v.views)::int AS views, MAX(p.i18n->'hy'->>'name') AS name FROM page_views v LEFT JOIN portfolio_projects p ON p.slug = v.key
        WHERE v.page = 'project' AND v.day BETWEEN $1::date AND $2::date GROUP BY v.key ORDER BY views DESC LIMIT 10`, args),
      db.query(`SELECT COALESCE(SUM(p.amount), 0) AS scheduled, COALESCE(SUM(p.amount) FILTER (WHERE p.paid_at IS NULL AND p.due_on < (now() AT TIME ZONE 'Asia/Yerevan')::date), 0) AS overdue
        FROM order_payments p JOIN orders o ON o.id = p.order_id WHERE o.status <> 'cancelled'`),
    ]);
    const v = Object.fromEntries(views.rows.map((r) => [r.page, r.views]));
    const c = counts.rows[0], m = money.rows[0];
    const svc = services.rows.map((r) => ({ kind: r.kind, role: r.role, name: r.name, orders: r.orders, value: num(r.value) }));
    // months with no orders are included so the chart has no gaps
    const months = [];
    for (let d = new Date(from.slice(0, 7) + '-01T00:00:00Z'); d.toISOString().slice(0, 7) <= to.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) {
      const key = d.toISOString().slice(0, 7);
      const r = monthly.rows.find((x) => x.month === key);
      months.push({ month: key, orders: r?.orders || 0, confirmed: r?.confirmed || 0, estimated: num(r?.estimated), confirmedValue: num(r?.confirmed_value) });
    }
    sendJson(ctx.res, 200, {
      range: { from, to },
      orders: c,
      value: {
        estimated: num(m.estimated), estimatedMonthly: num(m.estimated_monthly), confirmed: num(m.confirmed), confirmedWithoutPrice: m.confirmed_without_price,
        received: num(received.rows[0].received), receivedPayments: received.rows[0].payments,
        scheduled: num(schedule.rows[0].scheduled), overdue: num(schedule.rows[0].overdue),
      },
      discounts: { submitted: num(m.discounts_submitted), individual: num(m.discounts_individual) },
      topServices: svc.filter((r) => r.kind === 'service' && r.role === 'main').slice(0, 10),
      topPackages: svc.filter((r) => r.kind === 'package').slice(0, 10),
      topAddons: svc.filter((r) => r.role === 'addon').slice(0, 10),
      monthly: months,
      views: { home: v.home || 0, portfolio: v.portfolio || 0, project: v.project || 0, pricing: v.pricing || 0, order: v.order || 0, orderSubmitted: v.order_submitted || 0 },
      topProjects: topProjects.rows,
      conversion: {
        ordersPerPricingView: v.pricing ? c.total / v.pricing : null,
        ordersPerOrderFormView: v.order ? c.total / v.order : null,
      },
    }, NO_STORE);
  });

  // ---------- team: administrators and roles (owner only) ----------
  const T = '/api/admin/team';
  const opt = { auth: true, roles: ROLE_AREAS.team };
  const list = async () => (await db.query('SELECT id, username, role, created_at FROM admins ORDER BY username')).rows.map((a) => ({ id: a.id, username: a.username, role: a.role, createdAt: a.created_at }));
  R('GET', T, opt, async (ctx) => sendJson(ctx.res, 200, { items: await list() }, NO_STORE));
  R('POST', T, opt, async (ctx) => {
    const b = await readJson(ctx.req, 2000);
    const errors = {};
    const username = line(b.username, 100);
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) errors.username = '3-40 նիշ՝ լատինատառեր, թվեր, կետ, գծիկ։';
    if (!ADMIN_ROLES.includes(b.role)) errors.role = 'Ընտրեք դերը։';
    if (typeof b.password !== 'string' || b.password.length < 10 || b.password.length > 200) errors.password = 'Գաղտնաբառը՝ առնվազն 10 նիշ։';
    if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', 'Խնդրում ենք ուղղել նշված դաշտերը։', errors);
    const hash = await hashPassword(b.password);
    try {
      await withTransaction(db, async (c) => {
        const r = (await c.query('INSERT INTO admins (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id', [username, hash, b.role])).rows[0];
        await audit(c, ctx, 'admin', r.id, 'create', { username, role: b.role });
      });
    } catch (e) { if (isUnique(e)) throw new HttpError(422, 'validation_failed', 'Խնդրում ենք ուղղել նշված դաշտերը։', { username: 'Այս օգտանունն արդեն կա։' }); throw e; }
    sendJson(ctx.res, 201, { items: await list() }, NO_STORE);
  });
  const ownersLeft = async (c, exceptId) => (await c.query("SELECT COUNT(*)::int AS n FROM admins WHERE role = 'owner' AND id <> $1", [exceptId])).rows[0].n;
  R('PUT', `${T}/:id`, opt, async (ctx) => {
    const b = await readJson(ctx.req, 2000);
    const id = idParam(ctx.params.id);
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT * FROM admins WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw new HttpError(404, 'not_found', 'Չի գտնվել։');
      if (b.role !== undefined) {
        if (!ADMIN_ROLES.includes(b.role)) throw new HttpError(422, 'validation_failed', 'Անվավեր դեր։');
        if (cur.role === 'owner' && b.role !== 'owner' && !(await ownersLeft(c, id))) throw new HttpError(409, 'last_owner', 'Պետք է մնա առնվազն մեկ սեփականատեր։');
        await c.query('UPDATE admins SET role = $1, updated_at = now() WHERE id = $2', [b.role, id]);
        await c.query('DELETE FROM admin_sessions WHERE admin_id = $1 AND token_hash <> $2', [id, ctx.session.token_hash]); // new rights apply at next sign-in
        await audit(c, ctx, 'admin', id, 'role', { from: cur.role, to: b.role });
      }
      if (b.password !== undefined) {
        if (typeof b.password !== 'string' || b.password.length < 10 || b.password.length > 200) throw new HttpError(422, 'validation_failed', 'Գաղտնաբառը՝ առնվազն 10 նիշ։');
        await c.query('UPDATE admins SET password_hash = $1, updated_at = now() WHERE id = $2', [await hashPassword(b.password), id]);
        await c.query('DELETE FROM admin_sessions WHERE admin_id = $1 AND token_hash <> $2', [id, ctx.session.token_hash]);
        await audit(c, ctx, 'admin', id, 'password_reset');
      }
    });
    sendJson(ctx.res, 200, { items: await list() }, NO_STORE);
  });
  R('DELETE', `${T}/:id`, opt, async (ctx) => {
    const id = idParam(ctx.params.id);
    if (id === ctx.session.admin_id) throw new HttpError(409, 'self', 'Չեք կարող ջնջել ձեր սեփական հաշիվը։');
    await withTransaction(db, async (c) => {
      const cur = (await c.query('SELECT * FROM admins WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!cur) throw new HttpError(404, 'not_found', 'Չի գտնվել։');
      if (cur.role === 'owner' && !(await ownersLeft(c, id))) throw new HttpError(409, 'last_owner', 'Պետք է մնա առնվազն մեկ սեփականատեր։');
      await c.query('DELETE FROM admins WHERE id = $1', [id]);
      await audit(c, ctx, 'admin', id, 'delete', { username: cur.username });
    });
    sendJson(ctx.res, 200, { items: await list() }, NO_STORE);
  });

  R('GET', '/api/admin/sales-audit', { auth: true, roles: ['owner', 'manager'] }, async (ctx) => {
    const q = ctx.url.searchParams;
    const pageSize = Math.min(100, Math.max(1, parseInt(q.get('pageSize'), 10) || 50));
    const page = Math.max(1, parseInt(q.get('page'), 10) || 1);
    const entity = /^[a-z_]{1,40}$/.test(q.get('entity') || '') ? q.get('entity') : null;
    const where = entity ? 'WHERE entity = $3' : '';
    const rows = (await db.query(`SELECT * FROM sales_audit_log ${where} ORDER BY id DESC LIMIT $1 OFFSET $2`, entity ? [pageSize, (page - 1) * pageSize, entity] : [pageSize, (page - 1) * pageSize])).rows;
    const total = (await db.query(`SELECT COUNT(*)::int AS c FROM sales_audit_log ${entity ? 'WHERE entity = $1' : ''}`, entity ? [entity] : [])).rows[0].c;
    sendJson(ctx.res, 200, { items: rows.map((r) => ({ id: r.id, adminName: r.admin_name, entity: r.entity, entityId: r.entity_id, action: r.action, details: r.details, createdAt: r.created_at })), total, page, pageSize }, NO_STORE);
  });
}
