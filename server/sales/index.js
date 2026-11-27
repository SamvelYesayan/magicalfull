// Sales platform wiring: shared helpers (cache, audit log, file stores) handed to each module, plus the non-API
// routes it serves (SEO pages, /sitemap.xml, /robots.txt, /media/portfolio/...). See docs/SALES_PLATFORM.md.
import { HttpError } from '../http.js';
import { FileStore, PUBLIC_NAME } from './files.js';
import { registerPortfolio } from './portfolio.js';
import { registerPricing } from './pricing.js';
import { registerOrders } from './orders.js';
import { registerAnalytics } from './analytics.js';
import { createSeo } from './seo.js';

/** Small in-memory cache with TTL; `clear(prefix)` after every admin write. Short TTL keeps several instances in sync. */
class Cache {
  constructor() { this.m = new Map(); }
  async get(key, load, ttl = 30_000) {
    const e = this.m.get(key);
    if (e && Date.now() - e.at < ttl) return e.value;
    const p = e?.pending || load();
    this.m.set(key, { ...(e || {}), pending: p });
    try { const value = await p; this.m.set(key, { at: Date.now(), value }); return value; }
    catch (x) { this.m.delete(key); throw x; }
  }
  clear(prefix) { for (const k of this.m.keys()) if (k.startsWith(prefix)) this.m.delete(k); }
}

export function registerSales({ R, db, config, guard, sessionFrom, christmas }) {
  const closers = [];
  const k = {
    R, db, config, guard, sessionFrom,
    NO_STORE: { 'Cache-Control': 'private, no-store' },
    cache: new Cache(),
    store: new FileStore(config.portfolioUploadDir),
    privateStore: new FileStore(config.orderUploadDir),
    idParam: (v) => { if (!/^\d{1,9}$/.test(String(v))) throw new HttpError(404, 'not_found', 'Չի գտնվել։'); return Number(v); },
    audit: (c, ctx, entity, id, action, details = {}) => c.query('INSERT INTO sales_audit_log (admin_id, admin_name, entity, entity_id, action, details) VALUES ($1,$2,$3,$4,$5,$6)', [ctx.session.admin_id, ctx.session.username, entity, id, action, JSON.stringify(details)]),
    christmasActive: async () => { try { return await christmas.isActive(); } catch { return false; } },
    onClose: (fn) => closers.push(fn),
  };
  registerPortfolio(k);
  registerPricing(k);
  registerOrders(k);
  registerAnalytics(k);
  const seo = createSeo({ config, k });

  /** Non-API requests handled by the sales platform. Returns true when handled. */
  async function serve(req, res, path) {
    if (path.startsWith('/media/portfolio/')) {
      const name = path.slice('/media/portfolio/'.length);
      if ((req.method === 'GET' || req.method === 'HEAD') && PUBLIC_NAME.test(name) && k.store.send(req, res, name)) return true;
      return false;
    }
    if (path === '/sitemap.xml' && req.method === 'GET') { await seo.sitemap(res); return true; }
    if (path === '/robots.txt' && req.method === 'GET') { seo.robots(res); return true; }
    return seo.servePage(req, res, path);
  }
  return { serve, close: () => closers.forEach((f) => f()), invalidate: () => { k.cache.clear(''); } };
}
