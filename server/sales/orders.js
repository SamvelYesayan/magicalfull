// Orders: public submission (server-side prices, duplicate protection, transaction), signed tracking links for guest
// customers, attachments, and the admin order desk (status, notes, customer updates, agreed price with history,
// payment schedule, assignment, archive, CSV export).
import { HttpError, sendJson, readJson } from '../http.js';
import { withTransaction, isUnique, escapeLike } from '../db.js';
import { sha256, hmacToken, safeEqual, randomToken } from '../security.js';
import { randomBytes } from 'node:crypto';
import {
  normalizeOrderInput, newOrderNo, ORDER_NO_RE, ORDER_STATUSES, ORDER_STATUS_LABEL, ORDER_LIMITS, ROLE_AREAS, CONTACT_LABEL,
  OPTION_KIND_LABEL, line, text, fmtAmd,
} from '../../shared/sales.js';
import { validatePhone, validateEmail } from '../../shared/validation.js';
import { readRaw, sniffFile, originalNameOf, ATTACHMENT_EXT, MIME } from './files.js';

const ROLES = ROLE_AREAS.orders;
const V = 'Խնդրում ենք ուղղել նշված դաշտերը։';
const NF = 'Պատվերը չի գտնվել։';
const TRACK_DAYS = 180, LOOKUP_HOURS = 24, ATTACH_WINDOW_MS = 3 * 3600_000;
const num = (v) => (v === null || v === undefined ? null : Number(v));
const dateOnly = (d) => (d == null ? null : String(d instanceof Date ? d.toISOString() : d).slice(0, 10));

export function registerOrders(k) {
  const { R, db, config, audit, guard, NO_STORE, idParam, privateStore } = k;

  // ---------- signed tracking tokens: <id>.<version>.<expiry>.<hmac> (no database lookup needed to reject forgeries) ----------
  const sign = (id, ver, exp) => hmacToken(config.appSecret, 'order-track', `${id}.${ver}.${exp}`);
  const issueToken = (order, days = TRACK_DAYS, hours = null) => {
    const exp = Math.floor(Date.now() / 1000) + (hours ? hours * 3600 : days * 86400);
    return `${order.id}.${order.token_version}.${exp}.${sign(order.id, order.token_version, exp)}`;
  };
  async function orderFromToken(req) {
    const t = String(req.headers['x-order-token'] || '');
    const m = /^(\d{1,9})\.(\d{1,6})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(t);
    const bad = () => new HttpError(401, 'invalid_link', 'Հղումն անվավեր է կամ ժամկետանց։ Պատվերը գտնելու համար օգտագործեք «Հետևել պատվերին» ձևը։');
    if (!m) throw bad();
    const [, id, ver, exp, mac] = m;
    if (!safeEqual(mac, sign(id, ver, exp)) || Number(exp) * 1000 < Date.now()) throw bad();
    const o = (await db.query('SELECT * FROM orders WHERE id = $1', [Number(id)])).rows[0];
    if (!o || o.token_version !== Number(ver)) throw bad();
    return o;
  }

  // ---------- public: submit ----------
  R('POST', '/api/orders', {}, async (ctx) => {
    guard(ctx, 'order', 8, 60 * 60_000);
    const key = String(ctx.req.headers['idempotency-key'] || '');
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(key)) throw new HttpError(400, 'idempotency_key_required', 'Անվավեր հարցում։ Թարմացրեք էջը և փորձեք կրկին։');
    const body = await readJson(ctx.req, 30_000);
    if (typeof body.website === 'string' && body.website !== '') throw new HttpError(400, 'rejected', 'Հարցումը մերժվեց։');
    const age = Date.now() - Number(body.ts);
    if (!Number.isFinite(age) || age < 3000 || age > 24 * 3600_000) throw new HttpError(400, 'rejected', 'Հարցումը մերժվեց։ Թարմացրեք էջը և փորձեք կրկին։');
    const v = normalizeOrderInput(body);
    if (!v.ok) throw new HttpError(422, 'validation_failed', V, v.errors);
    const x = v.value;
    const idem = sha256('order:' + key);

    // the same Idempotency-Key replays the original answer (double click, network retry)
    const replay = (await db.query('SELECT * FROM orders WHERE idempotency_hash = $1', [idem])).rows[0];
    if (replay) return sendJson(ctx.res, 200, submitted(replay), NO_STORE);

    const ids = [...x.items, ...x.addons].map((i) => i.serviceId).sort((a, b) => a - b).join(',');
    const dedupe = sha256(`${x.phone}|${x.email}|${ids}`);
    let order;
    try {
      order = await withTransaction(db, async (c) => {
        const dup = (await c.query("SELECT 1 FROM orders WHERE dedupe_hash = $1 AND created_at > now() - interval '30 minutes' AND status <> 'cancelled'", [dedupe])).rows[0];
        if (dup) throw new HttpError(409, 'duplicate_order', 'Նույն հայտն արդեն ուղարկվել է վերջին րոպեներին։ Մեր մասնագետը շուտով կկապվի ձեզ հետ։ Փոփոխությունների համար օգտագործեք պատվերին հետևելու հղումը։');
        const q = await k.pricing.computeSelection(c, { items: x.items, addons: x.addons, promoCode: x.promoCode }, { lock: true });
        if (x.promoCode && q.code?.status === 'invalid') throw new HttpError(422, 'validation_failed', V, { promoCode: 'Պրոմոկոդն անվավեր է կամ այլևս չի գործում։' });
        // usage limits are counted inside this transaction (promotions + code rows are locked)
        for (const pid of q.usedPromos) {
          const r = await c.query('UPDATE promotions SET uses = uses + 1 WHERE id = $1 AND (max_uses IS NULL OR uses < max_uses) RETURNING id', [pid]);
          if (!r.rows.length) throw new HttpError(409, 'offer_changed', 'Առաջարկի պայմանները փոխվել են։ Ստուգեք ամփոփումը և ուղարկեք կրկին։');
        }
        if (q.code?.status === 'applied') await c.query('UPDATE promo_codes SET uses = uses + 1 WHERE id = $1', [q.code.codeId]);
        const snapshot = { version: 1, createdAt: new Date(q.now).toISOString(), currency: 'AMD', christmasActive: q.christmasActive, lines: q.lines, totals: q.totals, code: q.code ? { code: q.code.code, status: q.code.status } : null };
        const search = [x.firstName, x.lastName, x.phone, x.email, x.businessName, x.businessActivity, ...q.lines.flatMap((l) => [l.name.hy, l.name.en])].join(' ').toLowerCase();
        let row;
        for (let attempt = 0; attempt < 5 && !row; attempt++) {
          try {
            await c.query('SAVEPOINT ins');
            row = (await c.query(`INSERT INTO orders (order_no, lang, first_name, last_name, phone, email, contact_method, business_name, business_activity, description, existing_website, preferred_date, requirements,
                snapshot, promo_code, est_original, est_discount, est_total, est_monthly, est_initial, quote_requested, idempotency_hash, dedupe_hash, terms_accepted_at, search_text)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,now(),$24) RETURNING *`,
              [newOrderNo(randomBytes), x.lang, x.firstName, x.lastName, x.phone, x.email, x.contactMethod, x.businessName, x.businessActivity, x.description, x.existingWebsite, x.preferredDate, x.requirements,
                JSON.stringify(snapshot), q.code?.status === 'applied' ? q.code.code : null, q.totals.original, q.totals.discount || 0, q.totals.total, q.totals.monthly, q.totals.upfront, q.totals.quoteRequested, idem, dedupe, search])).rows[0];
            await c.query('RELEASE SAVEPOINT ins');
          } catch (e) {
            await c.query('ROLLBACK TO SAVEPOINT ins');
            if (isUnique(e, 'idempotency')) throw Object.assign(new Error('replay'), { replay: true });
            if (!isUnique(e, 'order_no')) throw e;
          }
        }
        if (!row) throw new Error('could not allocate an order number');
        for (const [i, l] of q.lines.entries()) {
          await c.query(`INSERT INTO order_items (order_id, role, service_id, option_id, service_kind, name, category, option_kind, months, original, final, saving, promotion_id, promotion, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
            [row.id, l.role, l.serviceId, l.optionId, l.serviceKind, l.name.hy, l.category.hy, l.optionKind, l.months, JSON.stringify(l.original || {}), JSON.stringify(l.final || {}), l.saving || 0, l.promotion?.id || null, l.promotion ? JSON.stringify({ id: l.promotion.id, type: l.promotion.type, value: l.promotion.value, name: l.promotion.i18n?.hy?.name || '' }) : null, i]);
        }
        await c.query("INSERT INTO order_events (order_id, type, to_status, body, visible) VALUES ($1, 'created', 'new', '', TRUE)", [row.id]);
        await c.query("INSERT INTO page_views (day, page, key, views) VALUES ((now() AT TIME ZONE 'Asia/Yerevan')::date, 'order_submitted', '', 1) ON CONFLICT (day, page, key) DO UPDATE SET views = page_views.views + 1");
        return row;
      });
    } catch (e) {
      if (e.replay) { const r = (await db.query('SELECT * FROM orders WHERE idempotency_hash = $1', [idem])).rows[0]; if (r) return sendJson(ctx.res, 200, submitted(r), NO_STORE); }
      throw e;
    }
    k.cache.clear('pricing'); // promotion usage counters changed
    notifyAdmin(order).catch(() => {});
    sendJson(ctx.res, 201, submitted(order), NO_STORE);
  });
  const submitted = (o) => ({ ok: true, orderNo: o.order_no, token: issueToken(o), createdAt: o.created_at, attachmentsUntil: new Date(Date.parse(o.created_at) + ATTACH_WINDOW_MS).toISOString() });

  /** Optional webhook (ORDER_WEBHOOK_URL) so the team hears about a new order. No customer contact data is sent. */
  async function notifyAdmin(o) {
    if (!config.orderWebhookUrl) return;
    const lines = (o.snapshot?.lines || []).map((l) => l.name?.hy).filter(Boolean);
    try {
      await fetch(config.orderWebhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(5000), body: JSON.stringify({ event: 'order.created', orderNo: o.order_no, services: lines, estimatedTotal: num(o.est_total), estimatedMonthly: num(o.est_monthly), currency: 'AMD', createdAt: o.created_at, admin: '/admin' }) });
    } catch (e) { console.error('[orders] webhook failed:', e.name); }
  }

  // ---------- public: attachments (only right after submitting, with the order's link) ----------
  R('POST', '/api/orders/attachments', {}, async (ctx) => {
    guard(ctx, 'order-upload', 20, 60 * 60_000);
    const o = await orderFromToken(ctx.req);
    if (Date.now() - Date.parse(o.created_at) > ATTACH_WINDOW_MS) throw new HttpError(409, 'window_closed', 'Ֆայլեր կարելի է կցել պատվերը ուղարկելուց հետո 3 ժամվա ընթացքում։ Լրացուցիչ ֆայլերի համար կապվեք մեզ հետ։');
    const n = (await db.query('SELECT COUNT(*)::int AS n FROM order_attachments WHERE order_id = $1', [o.id])).rows[0].n;
    if (n >= ORDER_LIMITS.attachments) throw new HttpError(409, 'too_many_files', `Կարելի է կցել առավելագույնը ${ORDER_LIMITS.attachments} ֆայլ։`);
    const buf = await readRaw(ctx.req, ORDER_LIMITS.attachmentMb * 1048576);
    const original = originalNameOf(ctx.req);
    const ext = sniffFile(buf, original);
    if (!ext || !ATTACHMENT_EXT.has(ext)) throw new HttpError(415, 'unsupported_media_type', 'Աջակցվում են PDF, JPG, PNG, WebP, DOCX, XLSX, PPTX և ZIP ֆայլեր։');
    const name = await privateStore.save(buf, ext);
    try {
      const r = await withTransaction(db, async (c) => {
        const row = (await c.query('INSERT INTO order_attachments (order_id, file_name, original_name, mime, size_bytes) VALUES ($1,$2,$3,$4,$5) RETURNING *', [o.id, name, original || `file.${ext}`, MIME[ext], buf.length])).rows[0];
        await c.query("INSERT INTO order_events (order_id, type, body, details) VALUES ($1, 'attachment', $2, $3)", [o.id, original, JSON.stringify({ attachmentId: row.id, sizeBytes: buf.length })]);
        return row;
      });
      sendJson(ctx.res, 201, { attachment: { id: r.id, name: r.original_name, sizeBytes: r.size_bytes } }, NO_STORE);
    } catch (e) { await privateStore.remove(name); throw e; }
  });

  // ---------- public: tracking ----------
  const customerView = async (o) => {
    const [ev, att, pay, assignee] = await Promise.all([
      db.query('SELECT * FROM order_events WHERE order_id = $1 AND visible ORDER BY id', [o.id]),
      db.query('SELECT id, original_name, size_bytes, created_at FROM order_attachments WHERE order_id = $1 ORDER BY id', [o.id]),
      db.query('SELECT * FROM order_payments WHERE order_id = $1 ORDER BY position, due_on', [o.id]),
      Promise.resolve(null),
    ]);
    void assignee;
    const snap = o.snapshot || {};
    return {
      orderNo: o.order_no, status: o.status, createdAt: o.created_at, lang: o.lang,
      lines: (snap.lines || []).map((l) => ({ role: l.role, name: l.name, category: l.category, optionKind: l.optionKind, optionLabel: l.optionLabel, months: l.months, isFrom: l.isFrom, quote: l.quote, original: l.original, final: l.final, saving: l.saving, percent: l.percent, promotion: l.promotion ? { i18n: l.promotion.i18n, type: l.promotion.type, value: l.promotion.value } : null })),
      totals: snap.totals || null, promoCode: o.promo_code,
      agreed: o.agreed_total != null || o.agreed_monthly != null ? { total: num(o.agreed_total), initial: num(o.agreed_initial), monthly: num(o.agreed_monthly), months: o.agreed_months, discount: num(o.agreed_discount) } : null,
      quoteText: o.quote_text || '', progress: o.progress,
      payments: pay.rows.map((p) => ({ dueOn: dateOnly(p.due_on), amount: num(p.amount), label: p.label, paid: !!p.paid_at })),
      timeline: ev.rows.map((e) => ({ type: e.type, toStatus: e.to_status, body: e.type === 'message' || e.type === 'status' ? e.body : '', createdAt: e.created_at })),
      attachments: att.rows.map((a) => ({ id: a.id, name: a.original_name, sizeBytes: a.size_bytes })),
      canAttach: Date.now() - Date.parse(o.created_at) < ATTACH_WINDOW_MS && att.rows.length < ORDER_LIMITS.attachments,
    };
  };
  R('GET', '/api/orders/track', {}, async (ctx) => {
    guard(ctx, 'track', 120, 10 * 60_000);
    const o = await orderFromToken(ctx.req);
    sendJson(ctx.res, 200, { order: await customerView(o) }, NO_STORE);
  });
  R('POST', '/api/orders/lookup', {}, async (ctx) => {
    guard(ctx, 'order-lookup', 10, 60 * 60_000);
    const b = await readJson(ctx.req, 1000);
    const no = line(b.orderNo, 20).toUpperCase();
    const ph = validatePhone(b.phone), em = validateEmail(b.email);
    const fail = new HttpError(404, 'not_found', 'Պատվերը չի գտնվել։ Ստուգեք պատվերի համարը, հեռախոսահամարը և էլ. փոստը (դրանք պետք է համընկնեն պատվերում նշվածների հետ)։');
    if (!ORDER_NO_RE.test(no) || ph.error || em.error) throw fail;
    guard(ctx, 'order-lookup-no:' + no, 5, 60 * 60_000);
    const o = (await db.query('SELECT * FROM orders WHERE order_no = $1', [no])).rows[0];
    if (!o || !safeEqual(o.phone, ph.value) || !safeEqual(o.email, em.value)) throw fail;
    sendJson(ctx.res, 200, { token: issueToken(o, null, LOOKUP_HOURS), orderNo: o.order_no }, NO_STORE);
  });
  R('GET', '/api/orders/attachments/:id', {}, async (ctx) => {
    const o = await orderFromToken(ctx.req);
    const a = (await db.query('SELECT * FROM order_attachments WHERE id = $1 AND order_id = $2', [idParam(ctx.params.id), o.id])).rows[0];
    if (!a || !privateStore.send(ctx.req, ctx.res, a.file_name, { download: a.original_name, cache: 'private, no-store' })) throw new HttpError(404, 'not_found', 'Ֆայլը չի գտնվել։');
  });

  // ---------- admin ----------
  const A = '/api/admin/orders';
  const opt = { auth: true, roles: ROLES };
  const orderById = async (c, id, lock = false) => {
    const r = (await c.query(`SELECT * FROM orders WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [idParam(id)])).rows[0];
    if (!r) throw new HttpError(404, 'not_found', NF);
    return r;
  };
  const event = (c, ctx, o, type, fields = {}) => c.query('INSERT INTO order_events (order_id, type, from_status, to_status, body, details, visible, admin_id, admin_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [o.id, type, fields.from ?? null, fields.to ?? null, fields.body ?? '', JSON.stringify(fields.details || {}), !!fields.visible, ctx.session.admin_id, ctx.session.username]);
  const touch = (c, o) => c.query('UPDATE orders SET updated_at = now() WHERE id = $1', [o.id]);

  const listOut = (o) => ({
    id: o.id, orderNo: o.order_no, status: o.status, createdAt: o.created_at, updatedAt: o.updated_at, archived: o.archived,
    customer: `${o.first_name} ${o.last_name}`, phone: o.phone, email: o.email, businessName: o.business_name,
    services: (o.snapshot?.lines || []).map((l) => ({ role: l.role, name: l.name?.hy, kind: l.serviceKind, optionKind: l.optionKind, months: l.months })),
    estOriginal: num(o.est_original), estDiscount: num(o.est_discount), estTotal: num(o.est_total), estMonthly: num(o.est_monthly), quoteRequested: o.quote_requested,
    agreedTotal: num(o.agreed_total), agreedMonthly: num(o.agreed_monthly), assigneeId: o.assignee_id, assignee: o.assignee_name || null,
  });
  function filters(q) {
    const args = [];
    const add = (v) => (args.push(v), '$' + args.length);
    const w = [];
    const archived = q.get('archived');
    if (archived === '1') w.push('o.archived'); else if (archived !== 'all') w.push('NOT o.archived');
    if (ORDER_STATUSES.includes(q.get('status'))) w.push(`o.status = ${add(q.get('status'))}`);
    const sid = Number(q.get('serviceId'));
    if (Number.isInteger(sid) && sid > 0) w.push(`EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND i.service_id = ${add(sid)})`);
    const aid = q.get('assigneeId');
    if (aid === 'none') w.push('o.assignee_id IS NULL'); else if (/^\d{1,9}$/.test(aid || '')) w.push(`o.assignee_id = ${add(Number(aid))}`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '')) w.push(`o.created_at >= (${add(q.get('from'))}::date::timestamp AT TIME ZONE 'Asia/Yerevan')`);
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '')) w.push(`o.created_at < ((${add(q.get('to'))}::date + 1)::timestamp AT TIME ZONE 'Asia/Yerevan')`);
    const t = String(q.get('q') || '').replace(/\u0000/g, '').trim().toLowerCase().slice(0, 100);
    if (t) {
      const asNo = t.toUpperCase();
      w.push(`(o.search_text LIKE ${add(`%${escapeLike(t)}%`)} ESCAPE '\\' OR o.order_no = ${add(asNo)})`);
    }
    return { where: w.length ? w.join(' AND ') : 'TRUE', args, add };
  }
  const SELECT = `SELECT o.*, a.username AS assignee_name FROM orders o LEFT JOIN admins a ON a.id = o.assignee_id`;

  R('GET', `${A}/summary`, opt, async (ctx) => {
    const r = (await db.query("SELECT COUNT(*) FILTER (WHERE status = 'new' AND NOT archived)::int AS new, COUNT(*) FILTER (WHERE NOT archived)::int AS open FROM orders")).rows[0];
    sendJson(ctx.res, 200, r, NO_STORE);
  });
  R('GET', A, opt, async (ctx) => {
    const q = ctx.url.searchParams;
    const f = filters(q);
    const pageSize = Math.min(100, Math.max(1, parseInt(q.get('pageSize'), 10) || 25));
    const total = (await db.query(`SELECT COUNT(*)::int AS c FROM orders o WHERE ${f.where}`, f.args)).rows[0].c;
    const page = Math.min(Math.max(1, parseInt(q.get('page'), 10) || 1), Math.max(1, Math.ceil(total / pageSize)));
    const sort = { created_desc: 'o.created_at DESC', created_asc: 'o.created_at ASC', total_desc: 'COALESCE(o.agreed_total, o.est_total) DESC NULLS LAST, o.id DESC' }[q.get('sort')] || 'o.created_at DESC';
    const rows = (await db.query(`${SELECT} WHERE ${f.where} ORDER BY ${sort}, o.id DESC LIMIT ${f.add(pageSize)} OFFSET ${f.add((page - 1) * pageSize)}`, f.args)).rows;
    const admins = (await db.query('SELECT id, username, role FROM admins ORDER BY username')).rows;
    const services = (await db.query("SELECT id, i18n->'hy'->>'name' AS name, kind FROM services ORDER BY position, id")).rows;
    sendJson(ctx.res, 200, { items: rows.map(listOut), total, page, pageSize, admins, services }, NO_STORE);
  });

  const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r;]/.test(s) || /^[=+\-@\t]/.test(s) ? `"${(/^[=+\-@\t]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s; };
  R('GET', `${A}/export.csv`, opt, async (ctx) => {
    guard(ctx, 'orders-export', 30, 60 * 60_000);
    const f = filters(ctx.url.searchParams);
    const rows = (await db.query(`${SELECT} WHERE ${f.where} ORDER BY o.created_at DESC LIMIT 20000`, f.args)).rows;
    const head = ['Պատվերի համար', 'Ամսաթիվ', 'Կարգավիճակ', 'Անուն Ազգանուն', 'Հեռախոս', 'Էլ. փոստ', 'Կապի նախընտրելի եղանակ', 'Բիզնես', 'Գործունեություն', 'Ծառայություն', 'Վճարման տարբերակ', 'Լրացուցիչ ծառայություններ',
      'Գնահատված արժեք մինչև զեղչը (֏)', 'Զեղչ (֏)', 'Գնահատված արժեք (֏)', 'Ամսական (֏)', 'Պրոմոկոդ', 'Համաձայնեցված արժեք (֏)', 'Համաձայնեցված ամսական (֏)', 'Ամիսներ', 'Պատասխանատու', 'Արխիվացված'];
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Yerevan', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const body = rows.map((o) => {
      const ls = o.snapshot?.lines || [];
      const main = ls.find((l) => l.role === 'main');
      return [o.order_no, fmt.format(new Date(o.created_at)), ORDER_STATUS_LABEL.hy[o.status], `${o.first_name} ${o.last_name}`, o.phone, o.email, CONTACT_LABEL.hy[o.contact_method] || o.contact_method, o.business_name, o.business_activity,
        main?.name?.hy || '', main ? (OPTION_KIND_LABEL.hy[main.optionKind] || '') + (main.months ? ` (${main.months} ամիս)` : '') : '', ls.filter((l) => l.role === 'addon').map((l) => l.name?.hy).join('; '),
        num(o.est_original), num(o.est_discount), num(o.est_total), num(o.est_monthly), o.promo_code || '', num(o.agreed_total), num(o.agreed_monthly), o.agreed_months, o.assignee_name || '', o.archived ? 'այո' : 'ոչ'].map(csvCell).join(',');
    });
    const csv = '﻿' + [head.map(csvCell).join(','), ...body].join('\r\n');
    const buf = Buffer.from(csv, 'utf8');
    await withTransaction(db, (c) => audit(c, ctx, 'order', null, 'export', { rows: rows.length }));
    ctx.res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="magical-orders-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'private, no-store' });
    ctx.res.end(buf);
  });

  const detail = async (o) => {
    const [items, ev, att, pay, admins] = await Promise.all([
      db.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY position', [o.id]),
      db.query('SELECT * FROM order_events WHERE order_id = $1 ORDER BY id DESC', [o.id]),
      db.query('SELECT * FROM order_attachments WHERE order_id = $1 ORDER BY id', [o.id]),
      db.query('SELECT * FROM order_payments WHERE order_id = $1 ORDER BY position, due_on', [o.id]),
      db.query('SELECT id, username, role FROM admins ORDER BY username'),
    ]);
    return {
      order: {
        ...listOut({ ...o, assignee_name: admins.rows.find((a) => a.id === o.assignee_id)?.username }),
        firstName: o.first_name, lastName: o.last_name, contactMethod: o.contact_method, lang: o.lang,
        businessActivity: o.business_activity, description: o.description, existingWebsite: o.existing_website, preferredDate: dateOnly(o.preferred_date), requirements: o.requirements,
        snapshot: o.snapshot, promoCode: o.promo_code, estInitial: num(o.est_initial),
        agreed: { total: num(o.agreed_total), initial: num(o.agreed_initial), monthly: num(o.agreed_monthly), months: o.agreed_months, discount: num(o.agreed_discount) },
        quoteText: o.quote_text, progress: o.progress, termsAcceptedAt: o.terms_accepted_at,
      },
      items: items.rows.map((i) => ({ id: i.id, role: i.role, serviceId: i.service_id, name: i.name, category: i.category, optionKind: i.option_kind, months: i.months, original: i.original, final: i.final, saving: num(i.saving), promotion: i.promotion })),
      events: ev.rows.map((e) => ({ id: e.id, type: e.type, from: e.from_status, to: e.to_status, body: e.body, details: e.details, visible: e.visible, adminName: e.admin_name, createdAt: e.created_at })),
      attachments: att.rows.map((a) => ({ id: a.id, name: a.original_name, mime: a.mime, sizeBytes: a.size_bytes, createdAt: a.created_at })),
      payments: pay.rows.map((p) => ({ id: p.id, dueOn: dateOnly(p.due_on), amount: num(p.amount), label: p.label, paidAt: p.paid_at, paidAmount: num(p.paid_amount) })),
      admins: admins.rows,
    };
  };
  R('GET', `${A}/:id`, opt, async (ctx) => sendJson(ctx.res, 200, await detail(await orderById(db, ctx.params.id)), NO_STORE));

  const mutate = (fn) => async (ctx) => {
    const b = await readJson(ctx.req, 20_000);
    const o = await withTransaction(db, async (c) => {
      const cur = await orderById(c, ctx.params.id, true);
      await fn(c, ctx, cur, b);
      await touch(c, cur);
      return (await c.query('SELECT * FROM orders WHERE id = $1', [cur.id])).rows[0];
    });
    sendJson(ctx.res, 200, await detail(o), NO_STORE);
  };

  R('POST', `${A}/:id/status`, opt, mutate(async (c, ctx, o, b) => {
    if (!ORDER_STATUSES.includes(b.status)) throw new HttpError(422, 'validation_failed', V, { status: 'Անվավեր կարգավիճակ։' });
    if (b.status === o.status) return;
    const note = text(b.message, 2000);
    await c.query('UPDATE orders SET status = $1 WHERE id = $2', [b.status, o.id]);
    // status changes are always visible to the customer; the optional message too
    await event(c, ctx, o, 'status', { from: o.status, to: b.status, body: note, visible: true });
    await audit(c, ctx, 'order', o.id, 'status', { from: o.status, to: b.status });
  }));
  R('POST', `${A}/:id/notes`, opt, mutate(async (c, ctx, o, b) => {
    const body = text(b.body, 4000);
    if (!body) throw new HttpError(422, 'validation_failed', V, { body: 'Գրեք տեքստը։' });
    await event(c, ctx, o, b.visible === true ? 'message' : 'note', { body, visible: b.visible === true });
  }));
  R('PUT', `${A}/:id/agreement`, opt, mutate(async (c, ctx, o, b) => {
    const errors = {};
    const n = (k, max = 1e10) => { const v = b[k]; if (v === null || v === undefined || v === '') return null; const x = Number(v); if (!Number.isInteger(x) || x < 0 || x > max) errors[k] = 'Անվավեր գումար։'; return x; };
    const next = { agreed_total: n('total'), agreed_initial: n('initial'), agreed_monthly: n('monthly'), agreed_months: n('months', 120), agreed_discount: n('discount') };
    if (next.agreed_months === 0) errors.months = 'Ամիսների քանակը՝ 1-ից 120։';
    const quote = text(b.quoteText, 4000);
    const reason = line(b.reason, 300);
    if (Object.keys(errors).length) throw new HttpError(422, 'validation_failed', V, errors);
    const before = { total: num(o.agreed_total), initial: num(o.agreed_initial), monthly: num(o.agreed_monthly), months: o.agreed_months, discount: num(o.agreed_discount), quoteText: o.quote_text };
    const after = { total: next.agreed_total, initial: next.agreed_initial, monthly: next.agreed_monthly, months: next.agreed_months, discount: next.agreed_discount, quoteText: quote };
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    await c.query('UPDATE orders SET agreed_total=$1, agreed_initial=$2, agreed_monthly=$3, agreed_months=$4, agreed_discount=$5, quote_text=$6 WHERE id=$7', [...Object.values(next), quote, o.id]);
    // the submission snapshot is never touched; every agreed-price change is kept with before/after
    await event(c, ctx, o, 'agreement', { body: reason, details: { before, after } });
    await audit(c, ctx, 'order', o.id, 'agreement', { before, after, reason });
  }));
  R('PUT', `${A}/:id/assign`, opt, mutate(async (c, ctx, o, b) => {
    const id = b.assigneeId == null || b.assigneeId === '' ? null : Number(b.assigneeId);
    if (id !== null && !(await c.query('SELECT 1 FROM admins WHERE id = $1', [id])).rows.length) throw new HttpError(422, 'validation_failed', V, { assigneeId: 'Աշխատակիցը չի գտնվել։' });
    if (id === o.assignee_id) return;
    await c.query('UPDATE orders SET assignee_id = $1 WHERE id = $2', [id, o.id]);
    const name = id ? (await c.query('SELECT username FROM admins WHERE id = $1', [id])).rows[0].username : '';
    await event(c, ctx, o, 'assign', { details: { assigneeId: id, assignee: name } });
  }));
  R('PUT', `${A}/:id/progress`, opt, mutate(async (c, ctx, o, b) => {
    const p = b.progress === null || b.progress === '' ? null : Number(b.progress);
    if (p !== null && (!Number.isInteger(p) || p < 0 || p > 100)) throw new HttpError(422, 'validation_failed', V, { progress: '0-ից 100։' });
    if (p === o.progress) return;
    await c.query('UPDATE orders SET progress = $1 WHERE id = $2', [p, o.id]);
    await event(c, ctx, o, 'progress', { details: { from: o.progress, to: p } });
  }));
  R('POST', `${A}/:id/archive`, opt, mutate(async (c, ctx, o, b) => {
    const a = b.archived === true;
    if (a === o.archived) return;
    await c.query('UPDATE orders SET archived = $1 WHERE id = $2', [a, o.id]);
    await event(c, ctx, o, 'archive', { details: { archived: a } });
    await audit(c, ctx, 'order', o.id, a ? 'archive' : 'unarchive');
  }));
  R('POST', `${A}/:id/revoke-links`, opt, mutate(async (c, ctx, o) => {
    await c.query('UPDATE orders SET token_version = token_version + 1 WHERE id = $1', [o.id]);
    await audit(c, ctx, 'order', o.id, 'revoke_links');
  }));
  R('POST', `${A}/:id/link`, opt, async (ctx) => {
    const o = await orderById(db, ctx.params.id);
    await withTransaction(db, (c) => audit(c, ctx, 'order', o.id, 'issue_link'));
    sendJson(ctx.res, 200, { path: `/order/track#t=${issueToken(o, 30)}`, days: 30 }, NO_STORE);
  });

  // payment schedule: replace the whole list (paid rows keep their payment data when sent back)
  R('PUT', `${A}/:id/payments`, opt, mutate(async (c, ctx, o, b) => {
    const list = Array.isArray(b.items) ? b.items.slice(0, 240) : null;
    if (!list) throw new HttpError(422, 'validation_failed', V, { items: 'Անվավեր ժամանակացույց։' });
    const rows = list.map((p, i) => {
      const due = String(p.dueOn || ''), amount = Number(p.amount);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(Date.parse(due)) || !Number.isInteger(amount) || amount < 0 || amount > 1e10) throw new HttpError(422, 'validation_failed', `Տող ${i + 1}՝ ստուգեք ամսաթիվը և գումարը։`);
      const paidAmount = p.paidAmount === '' || p.paidAmount == null ? null : Number(p.paidAmount);
      if (paidAmount !== null && (!Number.isInteger(paidAmount) || paidAmount < 0)) throw new HttpError(422, 'validation_failed', `Տող ${i + 1}՝ ստուգեք վճարված գումարը։`);
      const paidAt = p.paidAt ? new Date(Date.parse(p.paidAt)) : null;
      if (p.paidAt && !Number.isFinite(paidAt?.getTime())) throw new HttpError(422, 'validation_failed', `Տող ${i + 1}՝ ստուգեք վճարման ամսաթիվը։`);
      return { due, amount, label: line(p.label, 120), paidAt: paidAt ? paidAt.toISOString() : null, paidAmount: paidAt ? (paidAmount ?? amount) : null, i };
    });
    const before = (await c.query('SELECT due_on, amount, paid_at, paid_amount FROM order_payments WHERE order_id = $1 ORDER BY position', [o.id])).rows;
    await c.query('DELETE FROM order_payments WHERE order_id = $1', [o.id]);
    for (const r of rows) await c.query('INSERT INTO order_payments (order_id, due_on, amount, label, paid_at, paid_amount, position) VALUES ($1,$2,$3,$4,$5,$6,$7)', [o.id, r.due, r.amount, r.label, r.paidAt, r.paidAmount, r.i]);
    const paid = rows.filter((r) => r.paidAt).reduce((a, r) => a + r.paidAmount, 0);
    await event(c, ctx, o, 'schedule', { details: { count: rows.length, total: rows.reduce((a, r) => a + r.amount, 0), paid, beforeCount: before.length } });
    await audit(c, ctx, 'order', o.id, 'payments', { count: rows.length, paid });
  }));

  R('GET', `${A}/attachments/:id`, opt, async (ctx) => {
    const a = (await db.query('SELECT * FROM order_attachments WHERE id = $1', [idParam(ctx.params.id)])).rows[0];
    if (!a || !privateStore.send(ctx.req, ctx.res, a.file_name, { download: a.original_name, cache: 'private, no-store' })) throw new HttpError(404, 'not_found', 'Ֆայլը չի գտնվել։');
  });

  return { fmtAmd, randomToken };
}
