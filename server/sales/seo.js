// Server-rendered SEO for the new pages (/portfolio, /portfolio/<slug>, /pricing, /order...): title, description,
// canonical URL, Open Graph, structured data (JSON-LD), plus /sitemap.xml and /robots.txt. The page HTML files
// (dist/portfolio.html, pricing.html, order.html) carry a <!--seo-->...<!--/seo--> block that is replaced here.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fmtAmd } from '../../shared/sales.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ld = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const ROUTES = [
  [/^\/portfolio$/, 'portfolio.html', 'portfolio'],
  [/^\/portfolio\/([a-z0-9]+(?:-[a-z0-9]+)*)$/, 'portfolio.html', 'project'],
  [/^\/pricing$/, 'pricing.html', 'pricing'],
  [/^\/pricing\/compare$/, 'pricing.html', 'pricing'],
  [/^\/order$/, 'order.html', 'order'],
  [/^\/order\/track$/, 'order.html', 'private'],
  [/^\/order\/terms$/, 'order.html', 'terms'],
];

export function createSeo({ config, k }) {
  const site = config.siteUrl.replace(/\/$/, '');
  const files = new Map();
  const template = (name) => {
    const file = resolve(config.staticDir, name);
    let st; try { st = statSync(file); } catch { return null; }
    const c = files.get(file);
    if (c && c.mtime === st.mtimeMs) return c.html;
    const html = readFileSync(file, 'utf8');
    files.set(file, { mtime: st.mtimeMs, html });
    return html;
  };
  const abs = (p) => (p ? (/^https?:\/\//.test(p) ? p : site + p) : '');
  const DEFAULT_IMG = '/assets/magical-m.png';

  function head({ title, description, path, image, type = 'website', noindex = false, jsonld = null }) {
    const t = [
      `<title>${esc(title)}</title>`,
      `<meta name="description" content="${esc(description)}">`,
      noindex ? '<meta name="robots" content="noindex, nofollow">' : `<link rel="canonical" href="${esc(site + path)}">`,
      `<meta property="og:site_name" content="MAGICAL">`,
      `<meta property="og:type" content="${type}">`,
      `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(description)}">`,
      `<meta property="og:url" content="${esc(site + path)}">`,
      `<meta property="og:image" content="${esc(abs(image || DEFAULT_IMG))}">`,
      `<meta property="og:locale" content="hy_AM">`,
      `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    ];
    if (jsonld) t.push(`<script type="application/ld+json">${ld(jsonld)}</script>`);
    return t.join('\n');
  }
  const org = { '@type': 'Organization', name: 'MAGICAL', url: site + '/', logo: site + DEFAULT_IMG };

  async function meta(kind, m) {
    if (kind === 'portfolio') {
      const d = await k.portfolio.loadAll();
      return {
        title: 'Պորտֆոլիո — MAGICAL', path: '/portfolio', image: d.projects.find((p) => p.featured && p.cover)?.cover?.url,
        description: `MAGICAL-ի իրականացված նախագծերը՝ վեբ կայքեր, բջջային հավելվածներ, բրենդինգ և դիզայն (${d.projects.length} նախագիծ)։`,
        jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'MAGICAL Portfolio', url: site + '/portfolio', publisher: org,
          hasPart: d.projects.map((p) => ({ '@type': 'CreativeWork', name: p.i18n.hy?.name, url: `${site}/portfolio/${p.slug}` })) },
      };
    }
    if (kind === 'project') {
      const d = await k.portfolio.loadAll();
      const p = d.projects.find((x) => x.slug === m[1]);
      if (!p) return null;
      const t = p.i18n.hy || {};
      const description = t.seoDescription || [t.short, t.client && t.client !== t.name ? `Պատվիրատու՝ ${t.client}` : ''].filter(Boolean).join('։ ') || `${t.name} — MAGICAL-ի նախագիծ`;
      return {
        title: `${t.seoTitle || t.name} — MAGICAL պորտֆոլիո`, description, path: `/portfolio/${p.slug}`, image: p.cover?.url, type: 'article',
        jsonld: { '@context': 'https://schema.org', '@type': 'CreativeWork', name: t.name, description, url: `${site}/portfolio/${p.slug}`, image: p.media.filter((x) => x.kind === 'image').slice(0, 6).map((x) => abs(x.url)),
          creator: org, ...(p.completedOn ? { dateCreated: p.completedOn } : {}), ...(p.liveUrl ? { sameAs: p.liveUrl } : {}), ...(p.category ? { genre: p.category.i18n?.hy?.name } : {}) },
      };
    }
    if (kind === 'pricing') {
      const d = await k.pricing.publicPricing();
      const offers = [];
      for (const s of d.services) for (const o of s.options) {
        if (!o.pricing || o.kind !== 'one_time' || o.isFrom) continue;
        offers.push({ '@type': 'Offer', name: s.i18n.hy?.name, price: o.pricing.final.price, priceCurrency: 'AMD', url: `${site}/pricing#${s.slug}` });
      }
      const t = d.settings.i18n?.hy || {};
      return {
        title: 'Գնացուցակ — MAGICAL', path: '/pricing',
        description: [t.heroTitle, 'Վեբ կայքեր, առցանց խանութներ, բջջային հավելվածներ, CRM և բիզնեսի ավտոմատացում՝ միանվագ կամ 12/24 ամսական վճարումներով։'].filter(Boolean).join(' '),
        jsonld: { '@context': 'https://schema.org', '@type': 'OfferCatalog', name: 'MAGICAL — Գնացուցակ', url: site + '/pricing', provider: org, itemListElement: offers },
      };
    }
    if (kind === 'order') return { title: 'Պատվիրել ծառայություն — MAGICAL', description: 'Ընտրեք ծառայությունը կամ փաթեթը, վճարման տարբերակը և ուղարկեք հայտը։ Մեր մասնագետը կկապվի ձեզ հետ։', path: '/order' };
    if (kind === 'terms') return { title: 'Պատվերի պայմաններ և գաղտնիություն — MAGICAL', description: 'Պատվերի հայտի պայմանները և անձնական տվյալների մշակման կարգը։', path: '/order/terms' };
    return { title: 'Պատվերի կարգավիճակ — MAGICAL', description: 'Հետևեք ձեր պատվերի կարգավիճակին։', path: '/order/track', noindex: true };
  }

  /** Serves a page with its SEO head. Returns true when handled. */
  async function servePage(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    const p = path.replace(/\/+$/, '') || '/';
    const r = ROUTES.find(([re]) => re.test(p));
    if (!r) return false;
    const html = template(r[1]);
    if (!html) return false;
    let m = null, status = 200;
    try { m = await meta(r[2], r[0].exec(p)); } catch (e) { console.error('[seo]', e.code || e.message); }
    if (!m) { status = r[2] === 'project' ? 404 : 200; m = { title: 'Չի գտնվել — MAGICAL', description: 'Էջը չի գտնվել։', path: p, noindex: true }; }
    const out = html.replace(/<!--seo-->[\s\S]*?<!--\/seo-->/, head(m));
    const buf = Buffer.from(out);
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-cache', ...(m.noindex ? { 'X-Robots-Tag': 'noindex' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : buf);
    return true;
  }

  async function sitemap(res) {
    const [pf, pr] = await Promise.all([k.portfolio.loadAll(), k.pricing.publicPricing()]);
    void pr;
    const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
    const urls = [
      { loc: '/', pri: '1.0' }, { loc: '/portfolio', pri: '0.9', mod: day(Math.max(0, ...pf.projects.map((p) => Date.parse(p.updatedAt) || 0)) || null) }, { loc: '/pricing', pri: '0.9' }, { loc: '/order', pri: '0.6' }, { loc: '/pioneer-card', pri: '0.5' },
      ...pf.projects.map((p) => ({ loc: `/portfolio/${p.slug}`, pri: '0.7', mod: day(p.updatedAt) })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(site + u.loc)}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}<priority>${u.pri}</priority></url>`).join('\n')}\n</urlset>\n`;
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
    res.end(xml);
  }
  function robots(res) {
    const txt = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /order/track\nDisallow: /pioneer-card/account\n\nSitemap: ${site}/sitemap.xml\n`;
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.end(txt);
  }
  return { servePage, sitemap, robots, fmtAmd };
}
