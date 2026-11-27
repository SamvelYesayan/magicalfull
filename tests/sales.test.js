// Sales platform: imported content, pricing engine, promotions, scheduled prices, orders (snapshot, duplicates,
// tracking, access control), admin order desk, roles, SEO. Runs against the dedicated *_test database only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.js';
import { priceOption, baseAmounts, applyPromotion, normalizePromotion, promotionStatus } from '../shared/sales.js';

const SEED = readFileSync(new URL('../server/migrations-postgres/009_sales_content_import.sql', import.meta.url), 'utf8');
const SALES = 'order_attachments, order_events, order_items, order_payments, orders, page_views, payment_options, portfolio_media, portfolio_projects, portfolio_categories, price_history, price_schedules, pricing_settings, promo_codes, promotions, sales_audit_log, services, service_categories, comparison_features';

async function boot(extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mg-sales-'));
  const s = await start({ portfolioUploadDir: join(dir, 'pf'), orderUploadDir: join(dir, 'or'), siteUrl: 'https://magical.am', ...extra });
  await s.q(`TRUNCATE ${SALES} RESTART IDENTITY CASCADE`);
  await s.q(SEED); // the imported content, exactly as migration 009 creates it
  await s.q("UPDATE christmas_settings SET draft = '{}', published = '{}'");
  const a = await s.login();
  const adm = (path, opts = {}) => s.api('/api/admin' + path, { cookie: a.cookie, csrf: a.csrf, ...opts });
  return { s, a, adm };
}
const svc = async (s, slug) => (await s.api('/api/pricing')).data.services.find((x) => x.slug === slug);
let keyN = 0;
const order = (s, body, key = 'k'.repeat(16) + (++keyN) + Date.now()) => s.api('/api/orders', { method: 'POST', headers: { 'Idempotency-Key': key }, body: { ts: Date.now() - 10_000, acceptTerms: true, website: '', ...body } });
const customer = (n = 1) => ({ firstName: 'Արամ', lastName: 'Պետրոսյան', phone: `+3747712345${n}`, email: `client${n}@example.am`, contactMethod: 'phone' });
const project = { businessName: 'Թեստ ՍՊԸ', description: 'Կայք' };

test('pricing engine: amounts, percent / fixed discounts, priority and no stacking', () => {
  const inst = baseAmounts({ kind: 'installment', months: 24, monthly: 7000 });
  assert.equal(inst.total, 168000);
  assert.equal(baseAmounts({ kind: 'installment', months: 12, monthly: 1000, initial: 5000 }).total, 17000);
  assert.equal(applyPromotion(baseAmounts({ kind: 'one_time', price: 150000 }), { type: 'percent', value: 10 }).price, 135000);
  assert.equal(applyPromotion(baseAmounts({ kind: 'one_time', price: 150000 }), { type: 'fixed', value: 200000 }).price, 0, 'never below zero');
  const fx = applyPromotion(inst, { type: 'fixed', value: 24000 });
  assert.equal(fx.monthly, 6000); assert.equal(fx.total, 144000);
  const S = { id: 5, categoryId: 2, priceMode: 'fixed' }, O = { kind: 'one_time', price: 100000 };
  const promos = [
    { id: 1, active: true, type: 'percent', value: 10, scope: 'site', priority: 0 },
    { id: 2, active: true, type: 'percent', value: 30, scope: 'category', categoryIds: [2], priority: 0 },
    { id: 3, active: true, type: 'fixed', value: 5000, scope: 'service', serviceIds: [5], priority: 5 },
  ];
  const r = priceOption(S, O, promos);
  assert.equal(r.promotion.id, 3, 'higher priority wins even with a smaller saving');
  assert.equal(r.final.price, 95000); assert.equal(r.saving, 5000); assert.equal(r.percent, 5);
  const r2 = priceOption(S, O, promos.slice(0, 2));
  assert.equal(r2.promotion.id, 2); assert.equal(r2.final.price, 70000, 'only one discount is applied (no stacking)');
  const now = Date.now();
  assert.equal(priceOption(S, O, [{ ...promos[0], endsAt: new Date(now - 1).toISOString() }]).saving, 0, 'expired promotion ignored');
  assert.equal(priceOption(S, O, [{ ...promos[0], startsAt: new Date(now + 60_000).toISOString() }]).saving, 0, 'scheduled promotion not yet live');
  const xm = { ...promos[0], christmas: true, christmasBehavior: 'require_mode' };
  assert.equal(priceOption(S, O, [xm], { christmasActive: false }).saving, 0);
  assert.equal(priceOption(S, O, [xm], { christmasActive: true }).saving, 10000);
  assert.equal(priceOption(S, O, [{ ...xm, christmasBehavior: 'independent' }], { christmasActive: false }).saving, 10000);
  assert.equal(priceOption(S, O, [{ ...promos[0], codeRequired: true }]).saving, 0, 'code-only promotion needs its code');
  assert.equal(priceOption({ ...S, priceMode: 'contract' }, O, promos).saving, 0);
  assert.equal(promotionStatus({ active: true, endsAt: new Date(now - 5).toISOString() }, now), 'expired');
  assert.equal(normalizePromotion({ i18n: { hy: { name: 'x' } }, type: 'percent', value: 95, scope: 'site' }).ok, false, 'percent capped at 90');
  assert.equal(normalizePromotion({ i18n: { hy: { name: 'x' } }, type: 'percent', value: 10, scope: 'site', showCountdown: true }).ok, false, 'countdown needs a real end date');
});

test('imported content: portfolio from the PDF, prices from the commercial offer, SEO pages', async () => {
  const { s } = await boot();
  const pf = (await s.api('/api/portfolio')).data;
  assert.deepEqual(pf.projects.map((p) => p.slug), ['homely', 'strata-capital', 'france-formation', 'tsiran', 'semur', 'kidemly', 'moa-gaming', 'autozone-app', 'magical-branding', 'magical-visual-design', 'christmas-market']);
  const homely = (await s.api('/api/portfolio/homely')).data.project;
  assert.equal(homely.liveUrl, 'https://homely.am/'); assert.equal(homely.i18n.hy.short, 'Անշարժ գույքի հարթակ'); assert.equal(homely.media.length, 4);
  assert.equal((await s.api('/api/portfolio/nope')).status, 404);
  const pr = (await s.api('/api/pricing')).data;
  const one = (slug, kind, months) => pr.services.find((x) => x.slug === slug).options.find((o) => o.kind === kind && (o.months ?? null) === (months ?? null)).pricing.final;
  assert.equal(one('business-website', 'one_time').price, 150000);
  assert.equal(one('business-website', 'installment', 12).monthly, 13000);
  assert.equal(one('business-website', 'installment', 24).monthly, 7000);
  assert.equal(one('crm-system', 'one_time').price, 450000);
  assert.equal(one('business-start', 'installment', 24).monthly, 19000);
  assert.equal(one('business-pro', 'installment', 12).monthly, 72000);
  assert.equal(one('business-360', 'installment', 24).total, 69000 * 24);
  assert.equal(one('website-maintenance', 'subscription').monthly, 10000);
  assert.equal(pr.services.find((x) => x.slug === 'custom-system').options[0].isFrom, true);
  assert.equal(pr.services.filter((x) => x.inComparison).length, 3);
  assert.equal(pr.promotions.length, 0, 'no invented discounts');
  const page = await s.api('/portfolio/homely');
  assert.equal(page.status, 404, 'no dist in tests: SEO page falls through'); // STATIC_DIR=/nonexistent in tests
  const sm = await s.api('/sitemap.xml');
  assert.match(sm.data, /<loc>https:\/\/magical\.am\/portfolio\/homely<\/loc>/);
  assert.match((await s.api('/robots.txt')).data, /Disallow: \/admin/);
  await s.close();
});

test('portfolio admin: create, translate, publish, order, archive, delete; drafts are not public', async () => {
  const { s, adm } = await boot();
  assert.equal((await s.api('/api/admin/portfolio')).status, 401);
  const cats = (await adm('/portfolio')).data.categories;
  const bad = await adm('/portfolio/projects', { method: 'POST', body: { slug: 'Bad Slug', i18n: {} } });
  assert.equal(bad.status, 422); assert.ok(bad.data.error.fields.slug && bad.data.error.fields['i18n.hy.name']);
  const c = await adm('/portfolio/projects', { method: 'POST', body: { slug: 'new-shop', categoryId: cats[0].id, i18n: { hy: { name: 'Նոր խանութ', services: 'Վեբ կայք\nSEO' }, en: { name: 'New shop' } }, technologies: 'Node.js, PostgreSQL', liveUrl: 'https://example.am', featured: true } });
  assert.equal(c.status, 201); assert.deepEqual(c.data.project.technologies, ['Node.js', 'PostgreSQL']); assert.deepEqual(c.data.project.i18n.hy.services, ['Վեբ կայք', 'SEO']);
  const id = c.data.project.id;
  assert.equal((await s.api('/api/portfolio/new-shop')).status, 404, 'draft is not public');
  assert.equal((await adm('/portfolio/projects', { method: 'POST', body: { slug: 'new-shop', i18n: { hy: { name: 'x' } } } })).status, 422, 'duplicate slug');
  assert.equal((await adm(`/portfolio/projects/${id}/status`, { method: 'POST', body: { status: 'published' } })).status, 200);
  assert.equal((await s.api('/api/portfolio/new-shop')).data.project.i18n.en.name, 'New shop');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 3, 0x20, 0, 0, 2, 0x58]), Buffer.alloc(100)]);
  const up = await fetch(s.base + `/api/admin/portfolio/projects/${id}/media?role=desktop`, { method: 'POST', headers: { Cookie: (await s.login()).cookie, 'X-CSRF-Token': '' }, body: png });
  assert.equal(up.status, 403, 'upload needs CSRF');
  const a2 = await s.login();
  const up2 = await fetch(s.base + `/api/admin/portfolio/projects/${id}/media?role=desktop`, { method: 'POST', headers: { Cookie: a2.cookie, 'X-CSRF-Token': a2.csrf, 'X-File-Name': 'shot.png' }, body: png }).then(async (r) => ({ status: r.status, data: await r.json() }));
  assert.equal(up2.status, 201); assert.equal(up2.data.media.width, 800); assert.match(up2.data.media.url, /^\/media\/portfolio\/[a-z0-9]{24}\.png$/);
  assert.equal((await s.api(up2.data.media.url)).status, 200);
  const svg = await fetch(s.base + `/api/admin/portfolio/projects/${id}/media`, { method: 'POST', headers: { Cookie: a2.cookie, 'X-CSRF-Token': a2.csrf }, body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') });
  assert.equal(svg.status, 415, 'SVG / unknown files are refused');
  const all = (await adm('/portfolio')).data.projects.map((p) => p.id);
  assert.equal((await adm('/portfolio/order', { method: 'PUT', body: { ids: [id, ...all.filter((x) => x !== id)] } })).status, 200);
  assert.equal((await s.api('/api/portfolio')).data.projects[0].slug, 'new-shop', 'drag-and-drop order is public at once');
  assert.equal((await adm(`/portfolio/projects/${id}`, { method: 'DELETE' })).status, 409, 'must be archived first');
  await adm(`/portfolio/projects/${id}/status`, { method: 'POST', body: { status: 'archived' } });
  assert.equal((await adm(`/portfolio/projects/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await s.q("SELECT COUNT(*)::int AS n FROM sales_audit_log WHERE entity = 'portfolio'")).rows[0].n >= 5, true);
  await s.close();
});

test('pricing admin: edit options with history, scheduled price change applies, promotion expiry auto-deactivates', async () => {
  const { s, adm } = await boot();
  const site = await svc(s, 'business-website');
  const one = site.options.find((o) => o.kind === 'one_time');
  const opt = (await adm('/pricing')).data.options.find((o) => o.id === one.id);
  assert.equal((await adm(`/pricing/options/${one.id}`, { method: 'PUT', body: { ...opt, price: 160000 } })).status, 200);
  assert.equal((await svc(s, 'business-website')).options.find((o) => o.id === one.id).pricing.final.price, 160000, 'public price updated without deployment');
  const hist = (await adm(`/pricing/services/${site.id}/history`)).data.history;
  assert.ok(hist.some((h) => h.field === 'price' && h.oldValue === 150000 && h.newValue === 160000 && h.source === 'manual'));
  // scheduled change
  assert.equal((await adm(`/pricing/options/${one.id}/schedules`, { method: 'POST', body: { effectiveAt: new Date(Date.now() - 1000).toISOString(), changes: { price: 1 } } })).status, 422, 'must be in the future');
  const sc = await adm(`/pricing/options/${one.id}/schedules`, { method: 'POST', body: { effectiveAt: new Date(Date.now() + 1500).toISOString(), changes: { price: 170000 } } });
  assert.equal(sc.status, 201);
  await new Promise((r) => setTimeout(r, 2000));
  await adm('/pricing'); // the admin read (like every public read) runs the sweeper
  assert.equal((await s.q('SELECT price FROM payment_options WHERE id = $1', [one.id])).rows[0].price, '170000');
  assert.equal((await s.q("SELECT status FROM price_schedules WHERE id = $1", [sc.data.schedule.id])).rows[0].status, 'applied');
  // promotion that ends soon
  const p = await adm('/pricing/promotions', { method: 'POST', body: { i18n: { hy: { name: 'Կարճ ակցիա' } }, type: 'percent', value: 10, scope: 'site', active: true, endsAt: new Date(Date.now() + 1500).toISOString(), showCountdown: true } });
  assert.equal(p.status, 201);
  const live = (await svc(s, 'business-website')).options.find((o) => o.id === one.id).pricing;
  assert.equal(live.final.price, 153000); assert.equal(live.saving, 17000); assert.equal(live.percent, 10); assert.ok(live.promotion.countdown);
  await new Promise((r) => setTimeout(r, 1800));
  await adm('/pricing');
  const row = (await s.q('SELECT active, deactivated_reason FROM promotions WHERE id = $1', [p.data.promotion.id])).rows[0];
  assert.deepEqual(row, { active: false, deactivated_reason: 'expired' });
  assert.equal((await svc(s, 'business-website')).options.find((o) => o.id === one.id).pricing.saving, 0, 'no stale discount after expiry');
  assert.equal((await adm(`/pricing/promotions/${p.data.promotion.id}/active`, { method: 'POST', body: { active: true } })).status, 422, 'cannot re-enable an expired offer');
  // contract price mode hides amounts from visitors
  const full = (await adm('/pricing')).data.services.find((x) => x.slug === 'crm-system');
  await adm(`/pricing/services/${full.id}`, { method: 'PUT', body: { ...full, priceMode: 'contract' } });
  const crm = await svc(s, 'crm-system');
  assert.equal(crm.priceMode, 'contract'); assert.ok(crm.options.every((o) => o.pricing === null), 'no amounts are sent for «Պայմանագրային»');
  await s.close();
});

test('orders: server-side prices, promo code, snapshot, duplicates, idempotency, tracking and access control', async () => {
  const { s, adm } = await boot();
  const pro = await svc(s, 'business-pro');
  const o12 = pro.options.find((o) => o.months === 12);
  const maint = await svc(s, 'store-maintenance');
  const promo = (await adm('/pricing/promotions', { method: 'POST', body: { i18n: { hy: { name: 'Կոդով զեղչ' } }, type: 'percent', value: 20, scope: 'service', serviceIds: [pro.id], active: true, codeRequired: true, maxUses: 5 } })).data.promotion;
  assert.equal((await adm(`/pricing/promotions/${promo.id}/codes`, { method: 'POST', body: { code: 'pro20' } })).status, 201);
  const q = (await s.api('/api/pricing/quote', { method: 'POST', body: { items: [{ serviceId: pro.id, optionId: o12.id }], addons: [{ serviceId: maint.id }], promoCode: 'PRO20' } })).data;
  assert.equal(q.code.status, 'applied'); assert.equal(q.lines[0].final.monthly, 57600); assert.equal(q.totals.monthly, 57600 + 20000);
  assert.equal((await s.api('/api/pricing/quote', { method: 'POST', body: { items: [{ serviceId: pro.id }], promoCode: 'WRONG1' } })).data.code.status, 'invalid');
  // the client cannot send prices: extra fields are ignored, totals come from the server
  const r = await order(s, { items: [{ serviceId: pro.id, optionId: o12.id, price: 1 }], addons: [{ serviceId: maint.id }], promoCode: 'PRO20', customer: customer(1), project, total: 1 });
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.match(r.data.orderNo, /^MG-[2-9A-HJKMNP-Z]{6}$/);
  const row = (await s.q('SELECT * FROM orders WHERE order_no = $1', [r.data.orderNo])).rows[0];
  assert.equal(Number(row.est_total), 57600 * 12); assert.equal(Number(row.est_discount), 14400 * 12); assert.equal(Number(row.est_monthly), 77600); assert.equal(row.promo_code, 'PRO20');
  assert.equal((await s.q('SELECT uses FROM promo_codes WHERE code = $1', ['PRO20'])).rows[0].uses, 1);
  // duplicate submission (same customer + same services within 30 minutes) is refused; same key replays
  assert.equal((await order(s, { items: [{ serviceId: pro.id, optionId: o12.id }], addons: [{ serviceId: maint.id }], customer: customer(1), project })).status, 409);
  const key = 'replay-key-0123456789';
  const first = await order(s, { items: [{ serviceId: maint.id }], customer: customer(2), project }, key);
  const again = await order(s, { items: [{ serviceId: maint.id }], customer: customer(2), project }, key);
  assert.equal(first.status, 201); assert.equal(again.status, 200); assert.equal(again.data.orderNo, first.data.orderNo);
  assert.equal((await order(s, { items: [{ serviceId: pro.id }], customer: customer(3), project, acceptTerms: false })).status, 422, 'terms must be accepted');
  assert.equal((await order(s, { items: [{ serviceId: pro.id }], customer: customer(3), project, ts: Date.now() })).status, 400, 'too fast = bot');
  // price changes later never touch the stored order
  const opt = (await adm('/pricing')).data.options.find((o) => o.id === o12.id);
  await adm(`/pricing/options/${o12.id}`, { method: 'PUT', body: { ...opt, monthly: 99000 } });
  const tr = await s.api('/api/orders/track', { headers: { 'X-Order-Token': r.data.token } });
  assert.equal(tr.status, 200); assert.equal(tr.data.order.lines[0].final.monthly, 57600, 'snapshot preserved'); assert.equal(tr.data.order.status, 'new');
  // tracking security
  assert.equal((await s.api('/api/orders/track')).status, 401);
  const forged = r.data.token.replace(/^\d+/, String(Number(r.data.token.split('.')[0]) + 1));
  assert.equal((await s.api('/api/orders/track', { headers: { 'X-Order-Token': forged } })).status, 401, 'another order id with the same signature is refused');
  const other = await s.api('/api/orders/track', { headers: { 'X-Order-Token': first.data.token } });
  assert.equal(other.data.order.orderNo, first.data.orderNo, 'each token opens only its own order');
  assert.equal((await s.api('/api/orders/lookup', { method: 'POST', body: { orderNo: r.data.orderNo, phone: '077123451', email: 'wrong@example.am' } })).status, 404);
  const lk = await s.api('/api/orders/lookup', { method: 'POST', body: { orderNo: r.data.orderNo.toLowerCase(), phone: '077 12 34 51', email: 'CLIENT1@example.am' } });
  assert.equal(lk.status, 200); assert.equal((await s.api('/api/orders/track', { headers: { 'X-Order-Token': lk.data.token } })).data.order.orderNo, r.data.orderNo);
  // attachments
  const pdf = Buffer.from('%PDF-1.4\n' + 'x'.repeat(200));
  const att = await fetch(s.base + '/api/orders/attachments', { method: 'POST', headers: { 'X-Order-Token': r.data.token, 'X-File-Name': encodeURIComponent('բրիֆ.pdf') }, body: pdf });
  assert.equal(att.status, 201);
  const exe = await fetch(s.base + '/api/orders/attachments', { method: 'POST', headers: { 'X-Order-Token': r.data.token }, body: Buffer.from('MZ' + 'x'.repeat(100)) });
  assert.equal(exe.status, 415);
  // admin desk
  const id = row.id;
  const st = await adm(`/orders/${id}/status`, { method: 'POST', body: { status: 'offer_sent', message: 'Առաջարկն ուղարկված է ձեր էլ. փոստին։' } });
  assert.equal(st.status, 200);
  await adm(`/orders/${id}/notes`, { method: 'POST', body: { body: 'Ներքին նշում', visible: false } });
  await adm(`/orders/${id}/agreement`, { method: 'PUT', body: { total: 650000, discount: 41200, initial: 50000, monthly: 50000, months: 12, quoteText: 'Անհատական առաջարկ', reason: 'Բանակցություն' } });
  await adm(`/orders/${id}/payments`, { method: 'PUT', body: { items: [{ dueOn: '2026-12-01', amount: 50000, label: 'Նախնական', paidAt: new Date().toISOString() }, { dueOn: '2027-01-01', amount: 50000, label: '1/12' }] } });
  const det = (await adm(`/orders/${id}`)).data;
  assert.equal(det.order.agreed.total, 650000); assert.equal(det.payments.length, 2); assert.equal(det.payments[0].paidAmount, 50000);
  assert.ok(det.events.some((e) => e.type === 'agreement' && e.details.after.total === 650000 && e.details.before.total === null));
  assert.equal(det.order.snapshot.totals.total, 57600 * 12, 'agreement does not change the snapshot');
  const cv = (await s.api('/api/orders/track', { headers: { 'X-Order-Token': r.data.token } })).data.order;
  assert.equal(cv.status, 'offer_sent'); assert.equal(cv.agreed.total, 650000); assert.equal(cv.payments.length, 2);
  assert.ok(cv.timeline.some((e) => e.body === 'Առաջարկն ուղարկված է ձեր էլ. փոստին։'));
  assert.ok(!cv.timeline.some((e) => e.body === 'Ներքին նշում'), 'internal notes are never shown to the customer');
  assert.equal(cv.attachments.length, 1);
  const list = (await adm('/orders?q=' + encodeURIComponent('պետրոսյան'))).data;
  assert.equal(list.total, 2);
  const csv = await adm('/orders/export.csv');
  assert.equal(csv.status, 200); assert.match(csv.data.toString('utf8'), new RegExp(r.data.orderNo));
  await adm(`/orders/${id}/revoke-links`, { method: 'POST', body: {} });
  assert.equal((await s.api('/api/orders/track', { headers: { 'X-Order-Token': r.data.token } })).status, 401, 'revoked link');
  // analytics from real rows
  await adm(`/orders/${id}/status`, { method: 'POST', body: { status: 'confirmed' } });
  const an = (await adm('/analytics')).data;
  assert.equal(an.orders.total, 2); assert.equal(an.orders.confirmed, 1); assert.equal(an.value.confirmed, 650000); assert.equal(an.value.received, 50000);
  assert.equal(an.topPackages[0].name, 'BUSINESS PRO');
  await s.close();
});

test('roles: sales sees orders but not pricing or Pioneer Cards; editor the reverse; team is owner-only', async () => {
  const { s, adm } = await boot();
  assert.equal((await adm('/team', { method: 'POST', body: { username: 'seller', password: 'seller-pass-123', role: 'sales' } })).status, 201);
  assert.equal((await adm('/team', { method: 'POST', body: { username: 'editor1', password: 'editor-pass-123', role: 'editor' } })).status, 201);
  const sa = await s.login('seller', 'seller-pass-123');
  const as = (p, o = {}) => s.api('/api/admin' + p, { cookie: sa.cookie, csrf: sa.csrf, ...o });
  assert.equal((await as('/me')).data.role, 'sales');
  assert.equal((await as('/orders')).status, 200);
  assert.equal((await as('/analytics')).status, 200);
  assert.equal((await as('/pricing')).status, 403);
  assert.equal((await as('/pioneer/stats')).status, 403, 'older sections stay with owner/manager');
  assert.equal((await as('/team')).status, 403);
  const ed = await s.login('editor1', 'editor-pass-123');
  const ae = (p, o = {}) => s.api('/api/admin' + p, { cookie: ed.cookie, csrf: ed.csrf, ...o });
  assert.equal((await ae('/portfolio')).status, 200);
  assert.equal((await ae('/orders')).status, 403);
  const owner = (await adm('/team')).data.items.find((a) => a.username === 'magical');
  assert.equal((await adm(`/team/${owner.id}`, { method: 'PUT', body: { role: 'sales' } })).status, 409, 'the last owner cannot be demoted');
  await s.close();
});

test('Christmas-linked promotion follows Christmas Mode; regular discounts are independent', async () => {
  const { s, adm } = await boot();
  const site = await svc(s, 'business-website');
  await adm('/pricing/promotions', { method: 'POST', body: { i18n: { hy: { name: 'Ամանորյա զեղչ' } }, type: 'percent', value: 15, scope: 'site', active: true, christmas: true, christmasBehavior: 'require_mode', priority: 1 } });
  await adm('/pricing/promotions', { method: 'POST', body: { i18n: { hy: { name: 'Սովորական' } }, type: 'percent', value: 5, scope: 'site', active: true } });
  const price = async () => (await svc(s, 'business-website')).options.find((o) => o.kind === 'one_time').pricing;
  assert.equal((await price()).percent, 5, 'Christmas Mode off: only the regular discount');
  await adm('/christmas/mode', { method: 'POST', body: { mode: 'on' } });
  await new Promise((r) => setTimeout(r, 50));
  const p2 = await s.api('/api/pricing');
  // the christmas config cache is 15 s; publishing invalidates it in-process
  const one = p2.data.services.find((x) => x.id === site.id).options.find((o) => o.kind === 'one_time').pricing;
  assert.equal(p2.data.christmasActive, true); assert.equal(one.percent, 15); assert.equal(one.promotion.christmas, true);
  await adm('/christmas/mode', { method: 'POST', body: { mode: 'off' } });
  assert.equal((await price()).percent, 5);
  await s.close();
});
