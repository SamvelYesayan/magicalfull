// Admin -> «Պորտֆոլիոյի կառավարում»: projects (create, edit, translations, SEO, publish / unpublish / archive /
// delete, featured, home page, drag-and-drop order, preview), media (image/video upload, gallery order, cover, roles,
// alt texts) and categories. API: /api/admin/portfolio (server/sales/portfolio.js).
import { makeKit } from './admin-kit.js';

const STATUS = { draft: 'Սևագիր', published: 'Հրապարակված', archived: 'Արխիվացված' };
const ROLE = { desktop: 'Desktop (բրաուզերի շրջանակ)', mobile: 'Բջջային (հեռախոսի շրջանակ)', gallery: 'Պատկերասրահ' };
const STATE = [['', '— (չնշել)'], ['completed', 'Ավարտված'], ['in_progress', 'Ընթացքում'], ['maintained', 'Սպասարկվում է']];

export async function viewPortfolio(box, k) {
  const { h, api, upload, modal } = k;
  const K = makeKit(k);
  let D = null, filter = 'active';
  const list = h('div'), note = h('p.msg');
  const top = h('div.tools', {},
    h('button.btn.p.sm', { type: 'button', onclick: () => editProject(null) }, '+ Նոր նախագիծ'),
    h('button.btn.sm', { type: 'button', onclick: categories }, 'Կատեգորիաներ'),
    h('a.btn.sm', { href: '/portfolio?preview=1', target: '_blank', rel: 'noopener' }, 'Նախադիտել պորտֆոլիոն'),
    K.select({ f: filter }, 'f', [['active', 'Ակտիվ (սևագիր + հրապարակված)'], ['published', 'Հրապարակված'], ['draft', 'Սևագրեր'], ['archived', 'Արխիվ']], { onchange: (v) => { filter = v; draw(); } }),
    h('span.count'));
  box.append(h('p.lead', {}, 'Նախագծերը, դրանց պատկերները և թարգմանությունները պահվում են տվյալների բազայում և անմիջապես երևում են կայքում (/portfolio)։ Հերթականությունը փոխելու համար քաշեք տողը կամ օգտագործեք ↑/↓ կոճակները։'), top, note, list);

  async function load() { D = await api('/portfolio'); draw(); }
  const catName = (id) => D.categories.find((c) => c.id === id)?.i18n?.hy?.name || '—';
  function draw() {
    const items = D.projects.filter((p) => (filter === 'active' ? p.status !== 'archived' : p.status === filter));
    top.querySelector('.count').textContent = `Ընդամենը՝ ${items.length}`;
    if (!items.length) return list.replaceChildren(h('div.tbl', {}, h('div.empty', {}, 'Նախագծեր չկան։')));
    const ul = h('ul.slist', {}, items.map((p) => h('li.srow', { 'data-id': p.id },
      K.moveBtns(),
      p.cover ? h('img.thumb', { src: p.cover, alt: '', loading: 'lazy' }) : h('span.thumb.nothumb', {}, '—'),
      h('div.sname', {}, h('b', {}, p.name), h('small', {}, `${catName(p.categoryId)} · /portfolio/${p.slug} · ${p.media} մեդիա · ${p.views} դիտում`)),
      h('span.st.' + p.status, {}, STATUS[p.status]), p.featured ? h('span.st.feat', {}, '★ Ընտրված') : null, p.showOnHome ? h('span.st.home', {}, 'Գլխավոր էջ') : null,
      h('span.acts', {},
        h('button.btn.sm', { type: 'button', onclick: () => editProject(p.id) }, 'Խմբագրել'),
        h('a.btn.sm', { href: `/portfolio/${p.slug}?preview=1`, target: '_blank', rel: 'noopener' }, 'Նախադիտում'),
        p.status !== 'published' ? h('button.btn.sm.p', { type: 'button', onclick: () => setStatus(p, 'published') }, 'Հրապարակել') : h('button.btn.sm', { type: 'button', onclick: () => setStatus(p, 'draft') }, 'Հանել հրապարակումից'),
        p.status !== 'archived' ? h('button.btn.sm', { type: 'button', onclick: () => setStatus(p, 'archived') }, 'Արխիվացնել') : h('button.btn.sm.danger', { type: 'button', onclick: () => remove(p) }, 'Ջնջել')))));
    list.replaceChildren(ul);
    if (filter === 'active' || filter === 'published') K.sortable(ul, async () => {
      const shown = [...ul.children].map((r) => Number(r.dataset.id));
      const rest = D.projects.filter((p) => !shown.includes(p.id)).map((p) => p.id);
      try { await api('/portfolio/order', { method: 'PUT', body: { ids: [...shown, ...rest] } }); K.ok(note, 'Հերթականությունը պահպանված է։'); await load(); } catch (e) { K.showErrors(box, note, e); }
    });
  }
  async function setStatus(p, status) {
    try { await api(`/portfolio/projects/${p.id}/status`, { method: 'POST', body: { status } }); K.ok(note, `«${p.name}»՝ ${STATUS[status]}։`); await load(); } catch (e) { K.showErrors(box, note, e); }
  }
  async function remove(p) {
    if (!confirm(`Ջնջե՞լ «${p.name}» նախագիծը և դրա վերբեռնված ֆայլերը։ Այս գործողությունը հնարավոր չէ հետարկել։`)) return;
    try { await api(`/portfolio/projects/${p.id}`, { method: 'DELETE' }); K.ok(note, 'Ջնջված է։'); await load(); } catch (e) { K.showErrors(box, note, e); }
  }

  async function editProject(id) {
    let p;
    if (id) p = (await api(`/portfolio/projects/${id}`)).project;
    else p = { slug: '', categoryId: D.categories[0]?.id ?? null, i18n: { hy: {}, en: {} }, technologies: [], liveUrl: '', appStoreUrl: '', playStoreUrl: '', completedOn: '', projectState: '', featured: false, showOnHome: false, media: [] };
    const m = { ...p, technologies: (p.technologies || []).join(', ') };
    const n = h('p.msg');
    const mediaBox = h('div');
    const form = h('form.sform', { onsubmit: async (e) => {
      e.preventDefault();
      const body = { ...m, technologies: m.technologies, completedOn: m.completedOn || null };
      try {
        const r = id ? await api(`/portfolio/projects/${id}`, { method: 'PUT', body }) : await api('/portfolio/projects', { method: 'POST', body });
        K.ok(n, 'Պահպանված է։'); await load();
        if (!id) { close(); editProject(r.project.id); }
      } catch (x) { K.showErrors(form, n, x); }
    } },
      K.grid(K.row('Հասցե (slug) *', K.input(m, 'slug', { max: 80, placeholder: 'homely' }), `Էջը՝ /portfolio/${m.slug || '…'}`),
        K.row('Կատեգորիա', K.select(m, 'categoryId', [[null, '—'], ...D.categories.map((c) => [c.id, c.i18n?.hy?.name || c.slug])], { num: true })),
        K.row('Կարգավիճակ (նախագծի)', K.select(m, 'projectState', STATE)),
        K.row('Ավարտի ամսաթիվ', K.input(m, 'completedOn', { type: 'date' }))),
      h('div.cks', {}, K.check(m, 'featured', 'Ընտրված նախագիծ'), K.check(m, 'showOnHome', 'Ցույց տալ գլխավոր էջում')),
      K.i18nTabs(m.i18n, [['name', 'Անվանում', { max: 120, required: true }], ['client', 'Պատվիրատու / բրենդ', { max: 120 }], ['short', 'Կարճ նկարագրություն', { max: 300, rows: 2 }],
        ['description', 'Մանրամասն նկարագրություն', { max: 8000, rows: 6 }], ['services', 'Մատուցված ծառայություններ (մեկ տողում մեկը)', { list: true, rows: 3 }],
        ['seoTitle', 'SEO վերնագիր', { max: 70, hint: 'Դատարկ թողնելու դեպքում՝ անվանումը։' }], ['seoDescription', 'SEO նկարագրություն', { max: 170, rows: 2, hint: 'Դատարկ թողնելու դեպքում՝ կարճ նկարագրությունը։' }]]),
      K.grid(K.row('Տեխնոլոգիաներ (ստորակետով)', K.input(m, 'technologies', { max: 600 })), K.row('Կայքի հասցե', K.input(m, 'liveUrl', { type: 'url', placeholder: 'https://' })),
        K.row('App Store', K.input(m, 'appStoreUrl', { type: 'url', placeholder: 'https://' })), K.row('Google Play', K.input(m, 'playStoreUrl', { type: 'url', placeholder: 'https://' }))),
      n, h('div.macts', {}, h('button.btn.p', { type: 'submit' }, 'Պահպանել'), id ? h('a.btn', { href: `/portfolio/${m.slug}?preview=1`, target: '_blank', rel: 'noopener' }, 'Նախադիտում') : null));
    const close = modal(id ? `Նախագիծ՝ ${p.i18n?.hy?.name || p.slug}` : 'Նոր նախագիծ', h('div', {}, form, id ? mediaBox : h('p.lead', {}, 'Պատկերներ և տեսանյութեր ավելացնելու համար նախ պահպանեք նախագիծը։')));
    document.querySelector('.modal .mcard')?.classList.add('wide');
    if (id) drawMedia(id, p.media, p.coverMediaId, mediaBox);
  }

  function drawMedia(id, media, coverId, box2) {
    const n = h('p.msg');
    const role = { r: 'desktop' };
    const file = h('input', { type: 'file', multiple: true, accept: 'image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm' });
    const prog = h('span.muted');
    const doUpload = async () => {
      const files = [...file.files];
      for (const [i, f] of files.entries()) {
        try { await upload(`/portfolio/projects/${id}/media?role=${role.r}`, f, (x) => { prog.textContent = `${i + 1}/${files.length} · ${Math.round(x * 100)}%`; }); }
        catch (e) { K.showErrors(box2, n, e); }
      }
      prog.textContent = '';
      const d = (await api(`/portfolio/projects/${id}`)).project; await load(); drawMedia(id, d.media, d.coverMediaId, box2);
    };
    const ul = h('ul.mgrid', {}, media.map((x) => {
      const alt = { hy: x.alt?.hy || '', en: x.alt?.en || '' };
      const st = { role: x.role, visible: x.visible };
      const save = async (extra = {}) => { try { await api(`/portfolio/media/${x.id}`, { method: 'PATCH', body: { alt, role: st.role, visible: st.visible, ...extra } }); K.ok(n, 'Պահպանված է։'); await load(); if (extra.cover) { const d = (await api(`/portfolio/projects/${id}`)).project; drawMedia(id, d.media, d.coverMediaId, box2); } } catch (e) { K.showErrors(box2, n, e); } };
      return h('li.mcell', { 'data-id': x.id },
        x.kind === 'video' ? h('video', { src: x.url, muted: true, preload: 'metadata' }) : h('img', { src: x.thumb, alt: '', loading: 'lazy' }),
        h('div.mbar', {}, K.moveBtns(), x.id === coverId ? h('span.st.feat', {}, 'Շապիկ') : x.kind === 'image' ? h('button.btn.sm', { type: 'button', onclick: () => save({ cover: true }) }, 'Դարձնել շապիկ') : null),
        K.select(st, 'role', Object.entries(ROLE), { onchange: () => save() }),
        h('label.ck', {}, h('input', { type: 'checkbox', checked: st.visible, onchange: (e) => { st.visible = e.target.checked; save(); } }), ' Տեսանելի'),
        h('input', { value: alt.hy, maxlength: 200, placeholder: 'Alt (հայերեն)', onchange: (e) => { alt.hy = e.target.value; save(); } }),
        h('input', { value: alt.en, maxlength: 200, placeholder: 'Alt (English)', onchange: (e) => { alt.en = e.target.value; save(); } }),
        h('button.btn.sm.danger', { type: 'button', onclick: async () => { if (!confirm('Ջնջե՞լ այս ֆայլը։')) return; try { await api(`/portfolio/media/${x.id}`, { method: 'DELETE' }); const d = (await api(`/portfolio/projects/${id}`)).project; await load(); drawMedia(id, d.media, d.coverMediaId, box2); } catch (e) { K.showErrors(box2, n, e); } } }, 'Ջնջել'));
    }));
    box2.replaceChildren(h('h3.sub', {}, `Պատկերներ և տեսանյութեր (${media.length})`),
      h('div.tools', {}, K.select(role, 'r', Object.entries(ROLE)), file, h('button.btn.sm.p', { type: 'button', onclick: doUpload }, 'Վերբեռնել'), prog),
      h('p.lead', {}, 'JPEG, PNG, WebP, AVIF (մինչև 10 ՄԲ) կամ MP4, WebM (մինչև 80 ՄԲ)։ Desktop պատկերները ցուցադրվում են բրաուզերի, բջջայինները՝ հեռախոսի շրջանակում։'), n, ul);
    K.sortable(ul, async (ids) => { try { await api(`/portfolio/projects/${id}/media-order`, { method: 'PUT', body: { ids } }); K.ok(n, 'Հերթականությունը պահպանված է։'); await load(); } catch (e) { K.showErrors(box2, n, e); } });
  }

  function categories() {
    const n = h('p.msg'), wrap = h('div');
    const draw = () => {
      const ul = h('ul.slist', {}, D.categories.map((c) => h('li.srow', { 'data-id': c.id }, K.moveBtns(), h('div.sname', {}, h('b', {}, c.i18n?.hy?.name || c.slug), h('small', {}, `${c.i18n?.en?.name || ''} · ${c.slug}${c.active ? '' : ' · անջատված'}`)),
        h('span.acts', {}, h('button.btn.sm', { type: 'button', onclick: () => editCat(c) }, 'Խմբագրել'), h('button.btn.sm.danger', { type: 'button', onclick: async () => { if (!confirm('Ջնջե՞լ կատեգորիան։')) return; try { await api(`/portfolio/categories/${c.id}`, { method: 'DELETE' }); await load(); draw(); } catch (e) { K.showErrors(wrap, n, e); } } }, 'Ջնջել')))));
      wrap.replaceChildren(h('p.lead', {}, 'Կայքում ցուցադրվում են միայն այն կատեգորիաները, որոնցում կա հրապարակված նախագիծ։'), h('button.btn.sm.p', { type: 'button', onclick: () => editCat(null) }, '+ Նոր կատեգորիա'), n, ul);
      K.sortable(ul, async (ids) => { try { await api('/portfolio/categories-order', { method: 'PUT', body: { ids } }); await load(); K.ok(n, 'Պահպանված է։'); } catch (e) { K.showErrors(wrap, n, e); } });
    };
    const editCat = (c) => {
      const m = c ? JSON.parse(JSON.stringify(c)) : { slug: '', i18n: { hy: {}, en: {} }, active: true };
      const n2 = h('p.msg');
      const f = h('form.sform', { onsubmit: async (e) => { e.preventDefault(); try { await api(c ? `/portfolio/categories/${c.id}` : '/portfolio/categories', { method: c ? 'PUT' : 'POST', body: m }); await load(); draw(); K.ok(n, 'Պահպանված է։'); f.replaceWith(h('p.msg', {}, 'Պահպանված է։')); } catch (x) { K.showErrors(f, n2, x); } } },
        K.row('Հասցե (slug) *', K.input(m, 'slug', { max: 60 })), K.i18nTabs(m.i18n, [['name', 'Անվանում', { max: 80, required: true }], ['description', 'Նկարագրություն', { max: 400, rows: 2 }]]), K.check(m, 'active', 'Ակտիվ'), n2, h('button.btn.p', { type: 'submit' }, 'Պահպանել'));
      wrap.append(f);
    };
    draw();
    modal('Պորտֆոլիոյի կատեգորիաներ', wrap);
  }

  try { await load(); } catch (e) { if (e.message !== 'auth') K.showErrors(box, note, e); }
}
