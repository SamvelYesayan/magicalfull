// Admin -> «Պատվերների կառավարում» (list, search, filters, CSV export, order card: status, notes, customer updates,
// agreed price with history, payment schedule, assignment, progress, attachments, archive, tracking link),
// «Վաճառքի վիճակագրություն» (analytics from real records) and «Թիմ» (administrators and roles).
import { makeKit, AMD } from './admin-kit.js';
import { ORDER_STATUSES, ORDER_STATUS_LABEL, OPTION_KIND_LABEL, CONTACT_LABEL, ROLE_LABEL, ADMIN_ROLES } from '../../shared/sales.js';

const SL = ORDER_STATUS_LABEL.hy;
const EV = { created: 'Պատվերը ստացվել է', status: 'Կարգավիճակի փոփոխություն', note: 'Ներքին նշում', message: 'Հաղորդագրություն հաճախորդին', agreement: 'Համաձայնեցված պայմաններ', assign: 'Պատասխանատու', schedule: 'Վճարումների ժամանակացույց', payment: 'Վճարում', archive: 'Արխիվ', attachment: 'Կցված ֆայլ', progress: 'Ընթացք' };

export async function viewOrders(box, k) {
  const { h, api, modal, pager, debounce, when } = k;
  const K = makeKit(k);
  const f = { q: '', status: '', serviceId: '', assigneeId: '', from: '', to: '', archived: '', page: 1, sort: 'created_desc' };
  const list = h('div'), note = h('p.msg'), tools = h('div.tools');
  box.append(h('p.lead', {}, 'Գները պատվերում պահպանվում են հայտն ուղարկելու պահի դրությամբ և չեն փոխվում գնացուցակը փոխելիս։ Համաձայնեցված արժեքի յուրաքանչյուր փոփոխություն գրանցվում է պատմության մեջ։'), tools, note, list);
  const qs = () => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null));

  let meta = null;
  async function load() {
    try {
      const d = await api('/orders?' + qs());
      meta = d;
      f.page = d.page;
      drawTools();
      if (!d.items.length) return list.replaceChildren(h('div.tbl', {}, h('div.empty', {}, 'Պատվերներ չեն գտնվել։')));
      list.replaceChildren(h('div.tbl', {}, h('table', {},
        h('thead', {}, h('tr', {}, ['Համար', 'Ամսաթիվ', 'Հաճախորդ', 'Ծառայություն', 'Գնահատված', 'Համաձայնեցված', 'Պատասխանատու', 'Կարգավիճակ'].map((x) => h('th', {}, x)))),
        h('tbody', {}, d.items.map((o) => h('tr.clk' + (o.status === 'new' ? '.unread' : ''), { tabindex: 0, onclick: () => open(o.id), onkeydown: (e) => { if (e.key === 'Enter') open(o.id); } },
          h('td', {}, h('span.mono', {}, o.orderNo)), h('td', {}, when(o.createdAt)), h('td', {}, o.customer, h('br'), h('small.muted', {}, o.businessName || o.phone)),
          h('td', { style: 'white-space:normal;max-width:260px' }, o.services.map((s) => s.name + (s.role === 'addon' ? ' (լրաց.)' : '')).join(', ')),
          h('td', {}, o.quoteRequested && o.estTotal == null ? 'Անհատական' : AMD(o.estTotal), o.estMonthly ? h('small.muted', {}, ` · ${AMD(o.estMonthly)}/ամ`) : null),
          h('td', {}, o.agreedTotal != null ? AMD(o.agreedTotal) : '—'), h('td', {}, o.assignee || '—'),
          h('td', {}, h('span.st.o-' + o.status, {}, SL[o.status]), o.archived ? h('span.st', {}, ' արխիվ') : null)))))),
        pager(list, d.total, d.pageSize, d.page, (p) => { f.page = p; load(); }));
    } catch (e) { if (e.message !== 'auth') K.showErrors(box, note, e); }
  }
  function drawTools() {
    if (tools.childElementCount) return;
    const reload = () => { f.page = 1; load(); };
    tools.append(
      h('input', { type: 'search', placeholder: 'Որոնում՝ համար, անուն, հեռախոս, էլ. փոստ, բիզնես', 'aria-label': 'Որոնում', maxlength: 100, oninput: debounce((e) => { f.q = e.target.value; reload(); }) }),
      K.select(f, 'status', [['', 'Բոլոր կարգավիճակները'], ...ORDER_STATUSES.map((s) => [s, SL[s]])], { onchange: reload }),
      K.select(f, 'serviceId', [['', 'Բոլոր ծառայությունները'], ...meta.services.map((s) => [s.id, s.name + (s.kind === 'package' ? ' (փաթեթ)' : '')])], { onchange: reload }),
      K.select(f, 'assigneeId', [['', 'Բոլոր պատասխանատուները'], ['none', 'Առանց պատասխանատուի'], ...meta.admins.map((a) => [a.id, a.username])], { onchange: reload }),
      h('label.inl', {}, 'Սկսած ', h('input', { type: 'date', onchange: (e) => { f.from = e.target.value; reload(); } })),
      h('label.inl', {}, 'մինչև ', h('input', { type: 'date', onchange: (e) => { f.to = e.target.value; reload(); } })),
      K.select(f, 'archived', [['', 'Ակտիվ պատվերներ'], ['1', 'Արխիվ'], ['all', 'Բոլորը']], { onchange: reload }),
      K.select(f, 'sort', [['created_desc', 'Նորերը սկզբում'], ['created_asc', 'Հները սկզբում'], ['total_desc', 'Ըստ արժեքի']], { onchange: reload }),
      h('button.btn.sm', { type: 'button', onclick: async () => { try { await K.download('/orders/export.csv?' + qs(), 'orders.csv'); } catch (e) { K.showErrors(box, note, e); } } }, 'Արտահանել CSV (Excel)'));
  }

  async function open(id) {
    let d = await api(`/orders/${id}`);
    const wrap = h('div.odetail');
    const close = modal(`Պատվեր ${d.order.orderNo}`, wrap);
    document.querySelector('.modal .mcard')?.classList.add('wide');
    const act = async (path, method, bodyObj, n) => {
      try { d = await api(`/orders/${id}${path}`, { method, body: bodyObj }); draw(); load(); K.ok(wrap.querySelector('.top-msg'), 'Պահպանված է։'); return true; }
      catch (e) { K.showErrors(wrap, n || wrap.querySelector('.top-msg'), e); return false; }
    };
    function draw() {
      const o = d.order, snap = o.snapshot || {};
      const st = { status: o.status, message: '' };
      const ag = { total: o.agreed.total, initial: o.agreed.initial, monthly: o.agreed.monthly, months: o.agreed.months, discount: o.agreed.discount, quoteText: o.quoteText || '', reason: '' };
      const nt = { body: '', visible: false };
      const pays = d.payments.map((p) => ({ ...p, paid: !!p.paidAt }));
      const nAg = h('p.msg'), nPay = h('p.msg'), nNote = h('p.msg');
      const payBody = h('tbody');
      const drawPays = () => payBody.replaceChildren(...pays.map((p, i) => h('tr', {},
        h('td', {}, h('input', { type: 'date', value: p.dueOn, onchange: (e) => { p.dueOn = e.target.value; } })),
        h('td', {}, h('input', { value: p.label, maxlength: 120, onchange: (e) => { p.label = e.target.value; } })),
        h('td', {}, h('input', { type: 'number', min: 0, value: p.amount, onchange: (e) => { p.amount = Number(e.target.value); } })),
        h('td', {}, h('label.ck', {}, h('input', { type: 'checkbox', checked: p.paid, onchange: (e) => { p.paid = e.target.checked; p.paidAt = p.paid ? (p.paidAt || new Date().toISOString()) : null; drawPays(); } }), ' Վճարված')),
        h('td', {}, p.paid ? h('input', { type: 'number', min: 0, value: p.paidAmount ?? p.amount, onchange: (e) => { p.paidAmount = Number(e.target.value); } }) : '—'),
        h('td', {}, h('button.btn.sm', { type: 'button', onclick: () => { pays.splice(i, 1); drawPays(); } }, '×')))));
      drawPays();
      const gen = () => {
        const start = prompt('Առաջին վճարման ամսաթիվը (ՏՏՏՏ-ԱԱ-ՕՕ)', new Date().toISOString().slice(0, 10));
        if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return;
        const months = ag.months || snap.lines?.find((l) => l.role === 'main')?.months || 0, monthly = ag.monthly ?? null;
        pays.length = 0;
        const d0 = new Date(start + 'T00:00:00Z');
        if (ag.initial) pays.push({ dueOn: start, label: 'Նախնական վճար', amount: ag.initial, paid: false });
        if (months && monthly != null) for (let i = 0; i < months; i++) { const x = new Date(d0); x.setUTCMonth(x.getUTCMonth() + i + (ag.initial ? 1 : 0)); pays.push({ dueOn: x.toISOString().slice(0, 10), label: `Ամսական վճար ${i + 1}/${months}`, amount: monthly, paid: false }); }
        else if (ag.total != null && !ag.initial) pays.push({ dueOn: start, label: 'Միանվագ վճար', amount: ag.total, paid: false });
        drawPays();
      };
      const line = (l) => h('div.sum-line', {}, h('b', {}, l.name?.hy, l.role === 'addon' ? ' (լրացուցիչ)' : ''), h('small.muted', {}, ` · ${l.category?.hy || ''} · ${l.quote ? 'Անհատական առաջարկ' : (OPTION_KIND_LABEL.hy[l.optionKind] || '') + (l.months ? `, ${l.months} ամիս` : '')}`),
        !l.quote ? h('div.muted', {}, [
          l.final.price != null ? `Գին՝ ${AMD(l.final.price)}${l.original.price !== l.final.price ? ` (նախկին՝ ${AMD(l.original.price)})` : ''}` : null,
          l.final.initial ? `Նախնական՝ ${AMD(l.final.initial)}` : null,
          l.final.monthly != null ? `Ամսական՝ ${AMD(l.final.monthly)}${l.original.monthly !== l.final.monthly ? ` (նախկին՝ ${AMD(l.original.monthly)})` : ''}` : null,
          l.final.maintenance != null ? `Սպասարկում՝ ${AMD(l.final.maintenance)}/ամիս` : null,
          l.final.total != null ? `Ընդհանուր՝ ${AMD(l.final.total)}` : null,
          l.promotion ? `Զեղչ՝ ${l.promotion.i18n?.hy?.name || ''} (−${l.percent}%, ${AMD(l.saving)})` : null].filter(Boolean).join(' · ')) : null);
      wrap.replaceChildren(
        h('p.msg.top-msg'),
        h('div.ogrid', {},
          h('section', {}, h('h3.sub', {}, 'Հաճախորդ'), h('dl.kv', {},
            h('dt', {}, 'Անուն'), h('dd', {}, `${o.firstName} ${o.lastName}`), h('dt', {}, 'Հեռախոս'), h('dd', {}, h('a', { href: 'tel:' + o.phone }, o.phone)), h('dt', {}, 'Էլ. փոստ'), h('dd', {}, h('a', { href: 'mailto:' + o.email }, o.email)),
            h('dt', {}, 'Կապի եղանակ'), h('dd', {}, CONTACT_LABEL.hy[o.contactMethod] || o.contactMethod), h('dt', {}, 'Լեզու'), h('dd', {}, o.lang === 'en' ? 'English' : 'Հայերեն'), h('dt', {}, 'Ստացվել է'), h('dd', {}, when(o.createdAt))),
            h('h3.sub', {}, 'Նախագիծ'), h('dl.kv', {}, h('dt', {}, 'Բիզնես'), h('dd', {}, o.businessName || '—'), h('dt', {}, 'Ոլորտ'), h('dd', {}, o.businessActivity || '—'), h('dt', {}, 'Գործող կայք'), h('dd', {}, o.existingWebsite || '—'), h('dt', {}, 'Ցանկալի ժամկետ'), h('dd', {}, o.preferredDate || '—')),
            o.description ? h('div.body', {}, o.description) : null, o.requirements ? h('div.body', {}, 'Լրացուցիչ պահանջներ՝ ', o.requirements) : null,
            d.attachments.length ? h('div', {}, h('h3.sub', {}, 'Կցված ֆայլեր'), h('ul.flist', {}, d.attachments.map((a) => h('li', {}, h('button.lnk', { type: 'button', onclick: () => K.download(`/orders/attachments/${a.id}`, a.name).catch((e) => alert(e.message)) }, a.name), h('small.muted', {}, ` ${(a.sizeBytes / 1048576).toFixed(2)} ՄԲ`))))) : null),
          h('section', {}, h('h3.sub', {}, 'Կարգավիճակ'),
            h('div.tools', {}, K.select(st, 'status', ORDER_STATUSES.map((s) => [s, SL[s]])), h('button.btn.sm.p', { type: 'button', onclick: () => act('/status', 'POST', st) }, 'Փոխել')),
            K.row('Հաղորդագրություն հաճախորդին (ըստ ցանկության, տեսանելի է հետևելու էջում)', K.input(st, 'message', { rows: 2, max: 2000 })),
            h('div.tools', {}, h('label', {}, 'Պատասխանատու '), K.select({ a: o.assigneeId }, 'a', [[null, '—'], ...d.admins.map((a) => [a.id, a.username])], { num: true, onchange: (v) => act('/assign', 'PUT', { assigneeId: v }) })),
            h('div.tools', {}, h('label', {}, 'Ընթացք (%) '), h('input', { type: 'number', min: 0, max: 100, value: o.progress ?? '', style: 'width:90px', onchange: (e) => act('/progress', 'PUT', { progress: e.target.value === '' ? null : Number(e.target.value) }) })),
            h('div.tools', {}, h('button.btn.sm', { type: 'button', onclick: async () => { const r = await api(`/orders/${id}/link`, { method: 'POST' }); const url = location.origin + r.path; try { await navigator.clipboard.writeText(url); } catch { /* ignore */ } prompt('Հաճախորդի հետևելու հղումը (30 օր, պատճենված է)', url); } }, 'Ստանալ հետևելու հղում'),
              h('button.btn.sm', { type: 'button', onclick: () => { if (confirm('Անվավեր դարձնե՞լ այս պատվերի բոլոր նախկին հղումները։')) act('/revoke-links', 'POST', {}); } }, 'Չեղարկել հղումները'),
              h('button.btn.sm', { type: 'button', onclick: () => act('/archive', 'POST', { archived: !o.archived }) }, o.archived ? 'Հանել արխիվից' : 'Արխիվացնել')))),
        h('h3.sub', {}, 'Ծառայություններ (հայտն ուղարկելու պահի գներով)'), h('div.sum', {}, (snap.lines || []).map(line)),
        snap.totals ? h('p', {}, `Գնահատված՝ ${AMD(snap.totals.total)}${snap.totals.discount ? ` (զեղչ՝ ${AMD(snap.totals.discount)}, մինչև զեղչը՝ ${AMD(snap.totals.original)})` : ''}${snap.totals.monthly != null ? ` · ամսական՝ ${AMD(snap.totals.monthly)}` : ''}${o.promoCode ? ` · պրոմոկոդ՝ ${o.promoCode}` : ''}`) : null,
        h('h3.sub', {}, 'Համաձայնեցված պայմաններ / անհատական առաջարկ'),
        K.grid(K.row('Վերջնական արժեք (֏)', K.input(ag, 'total', { type: 'number', min: 0 })), K.row('Անհատական զեղչ (֏)', K.input(ag, 'discount', { type: 'number', min: 0 })), K.row('Նախնական վճար (֏)', K.input(ag, 'initial', { type: 'number', min: 0 })),
          K.row('Ամսական վճար (֏)', K.input(ag, 'monthly', { type: 'number', min: 0 })), K.row('Ամիսներ', K.input(ag, 'months', { type: 'number', min: 1 }))),
        K.row('Առաջարկի տեքստ հաճախորդի համար', K.input(ag, 'quoteText', { rows: 3, max: 4000 })), K.row('Փոփոխության պատճառ (ներքին)', K.input(ag, 'reason', { max: 300 })),
        nAg, h('button.btn.sm.p', { type: 'button', onclick: () => act('/agreement', 'PUT', ag, nAg) }, 'Պահպանել պայմանները'),
        h('h3.sub', {}, 'Վճարումների ժամանակացույց'),
        h('div.tbl', {}, h('table', {}, h('thead', {}, h('tr', {}, ['Ժամկետ', 'Նկարագրություն', 'Գումար (֏)', 'Վիճակ', 'Ստացված (֏)', ''].map((x) => h('th', {}, x)))), payBody)),
        h('div.tools', {}, h('button.btn.sm', { type: 'button', onclick: () => { pays.push({ dueOn: new Date().toISOString().slice(0, 10), label: '', amount: 0, paid: false }); drawPays(); } }, '+ Տող'),
          h('button.btn.sm', { type: 'button', onclick: gen }, 'Ստեղծել համաձայնեցված պայմաններից'),
          h('button.btn.sm.p', { type: 'button', onclick: () => act('/payments', 'PUT', { items: pays.map((p) => ({ dueOn: p.dueOn, label: p.label, amount: p.amount, paidAt: p.paid ? p.paidAt || new Date().toISOString() : null, paidAmount: p.paid ? p.paidAmount ?? p.amount : null })) }, nPay) }, 'Պահպանել ժամանակացույցը')), nPay,
        h('h3.sub', {}, 'Նշումներ և հաղորդագրություններ'),
        K.input(nt, 'body', { rows: 3, max: 4000, placeholder: 'Տեքստ…' }), h('div.tools', {}, K.check(nt, 'visible', 'Տեսանելի հաճախորդին (հետևելու էջում)'), h('button.btn.sm.p', { type: 'button', onclick: () => act('/notes', 'POST', nt, nNote) }, 'Ավելացնել')), nNote,
        h('h3.sub', {}, 'Պատմություն'), h('ul.tlist', {}, d.events.map((e) => h('li', {}, h('small.muted', {}, `${when(e.createdAt)} · ${e.adminName || 'հաճախորդ'}`), h('b', {}, ' ', EV[e.type] || e.type, e.type === 'status' ? `՝ ${SL[e.from] || ''} → ${SL[e.to]}` : '', e.visible && e.type !== 'created' ? ' (տեսանելի հաճախորդին)' : ''),
          e.body ? h('div', {}, e.body) : null,
          e.type === 'agreement' ? h('div.muted', {}, `${AMD(e.details.before?.total)} → ${AMD(e.details.after?.total)}; ամսական ${AMD(e.details.before?.monthly)} → ${AMD(e.details.after?.monthly)}`) : null,
          e.type === 'assign' ? h('div.muted', {}, e.details.assignee || '—') : null,
          e.type === 'schedule' ? h('div.muted', {}, `${e.details.count} վճար, ընդամենը ${AMD(e.details.total)}, ստացված ${AMD(e.details.paid)}`) : null,
          e.type === 'progress' ? h('div.muted', {}, `${e.details.from ?? '—'}% → ${e.details.to ?? '—'}%`) : null))));
    }
    draw();
    void close;
  }
  await load();
}

// ---------------------------------------------------------------- analytics
export async function viewAnalytics(box, k) {
  const { h, api } = k;
  const K = makeKit(k);
  const r = { from: '', to: '' };
  const out = h('div'), note = h('p.msg');
  box.append(h('div.tools', {}, h('label.inl', {}, 'Սկսած ', h('input', { type: 'date', onchange: (e) => { r.from = e.target.value; load(); } })), h('label.inl', {}, 'մինչև ', h('input', { type: 'date', onchange: (e) => { r.to = e.target.value; load(); } }))), note, out);
  const tile = (label, value, hint) => h('div.kpi', {}, h('span', {}, label), h('b', {}, value), hint ? h('small', {}, hint) : null);
  const pct = (x) => (x == null ? '—' : (x * 100).toFixed(1) + '%');
  async function load() {
    try {
      const d = await api('/analytics?' + new URLSearchParams(Object.entries(r).filter(([, v]) => v)));
      const max = Math.max(1, ...d.monthly.map((m) => m.orders));
      const tbl = (title, rows) => h('div.card-a', {}, h('h3.sub', {}, title), rows.length ? h('table.mini', {}, h('tbody', {}, rows.map((x) => h('tr', {}, h('td', {}, x.name), h('td', {}, x.orders + ' պատվեր'), h('td', {}, x.value ? AMD(x.value) : ''))))) : h('p.muted', {}, 'Տվյալներ չկան։'));
      out.replaceChildren(
        h('p.lead', {}, `Ժամանակահատված՝ ${d.range.from} – ${d.range.to}։ Բոլոր թվերը հաշվարկվում են տվյալների բազայի իրական գրառումներից։`),
        h('div.kpis', {}, tile('Ընդամենը պատվեր', d.orders.total), tile('Նոր', d.orders.new), tile('Հաստատված / մշակման մեջ / ավարտված', d.orders.confirmed), tile('Ավարտված', d.orders.completed), tile('Չեղարկված', d.orders.cancelled), tile('Անհատական առաջարկի հայտեր', d.orders.quotes)),
        h('div.kpis', {},
          tile('Գնահատված արժեք', AMD(d.value.estimated), 'Հայտերի գնահատված արժեքը (առանց չեղարկվածների), ըստ հայտի պահի գների'),
          tile('Հաստատված պայմանագրային արժեք', AMD(d.value.confirmed), d.value.confirmedWithoutPrice ? `${d.value.confirmedWithoutPrice} հաստատված պատվեր դեռ առանց համաձայնեցված գնի` : 'Համաձայնեցված արժեքներ (հաստատված, մշակման մեջ, ավարտված)'),
          tile('Ստացված վճարումներ', AMD(d.value.received), `${d.value.receivedPayments} վճար՝ նշված որպես ստացված`),
          tile('Ժամանակացույցով սպասվող', AMD(d.value.scheduled), d.value.overdue ? `Ժամկետանց՝ ${AMD(d.value.overdue)}` : null),
          tile('Կիրառված զեղչեր', AMD(d.discounts.submitted + d.discounts.individual), `Ակցիաներ՝ ${AMD(d.discounts.submitted)} · անհատական՝ ${AMD(d.discounts.individual)}`)),
        h('div.card-a', {}, h('h3.sub', {}, 'Պատվերներ ըստ ամիսների'), h('div.bars', { role: 'img', 'aria-label': 'Պատվերների քանակն ըստ ամիսների' }, d.monthly.map((m) => h('div.bar-c', { title: `${m.month}: ${m.orders} պատվեր, ${m.confirmed} հաստատված, գնահատված ${AMD(m.estimated)}` },
          h('span.bv', {}, m.orders || ''), h('div.bar-t', {}, h('i', { style: `height:${(m.orders / max) * 100}%` }), h('i.cf', { style: `height:${(m.confirmed / max) * 100}%` })), h('small', {}, m.month.slice(2)))))),
        h('div.agrid', {}, tbl('Ամենապահանջված ծառայություններ', d.topServices), tbl('Ամենահանրաճանաչ փաթեթներ', d.topPackages), tbl('Լրացուցիչ ծառայություններ', d.topAddons),
          h('div.card-a', {}, h('h3.sub', {}, 'Դիտումներ և փոխակերպում'), h('table.mini', {}, h('tbody', {},
            [['Գլխավոր էջ', d.views.home], ['Պորտֆոլիո', d.views.portfolio], ['Նախագծերի էջեր', d.views.project], ['Գնացուցակ', d.views.pricing], ['Պատվերի ձև', d.views.order], ['Ուղարկված հայտեր', d.views.orderSubmitted],
              ['Պատվեր / գնացուցակի դիտում', pct(d.conversion.ordersPerPricingView)], ['Պատվեր / պատվերի ձևի դիտում', pct(d.conversion.ordersPerOrderFormView)]].map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, String(b))))))),
          h('div.card-a', {}, h('h3.sub', {}, 'Ամենադիտված նախագծեր'), d.topProjects.length ? h('table.mini', {}, h('tbody', {}, d.topProjects.map((p) => h('tr', {}, h('td', {}, p.name || p.slug), h('td', {}, p.views + ' դիտում'))))) : h('p.muted', {}, 'Տվյալներ չկան։'))),
        h('p.lead', {}, 'Դիտումները հաշվվում են առանց cookie-ների և անձնական տվյալների (օրական ընդհանուր թիվ)։ Ռոբոտների այցելությունները հնարավորինս բացառվում են։'));
    } catch (e) { if (e.message !== 'auth') K.showErrors(box, note, e); }
  }
  await load();
}

// ---------------------------------------------------------------- team
export async function viewTeam(box, k) {
  const { h, api, when } = k;
  const K = makeKit(k);
  const out = h('div'), note = h('p.msg');
  const RD = { owner: 'բոլոր բաժինները', manager: 'բոլոր բաժինները, բացի «Թիմ»-ից', editor: 'պորտֆոլիո և գնացուցակ', sales: 'պատվերներ և վիճակագրություն' };
  box.append(h('p.lead', {}, 'Դերեր՝ ' + ADMIN_ROLES.map((r) => `${ROLE_LABEL[r]} (${RD[r]})`).join('; ') + '։ Դերի փոփոխությունը ուժի մեջ է մտնում հաջորդ մուտքից։'), note, out);
  const draw = (items) => {
    const m = { username: '', password: '', role: 'sales' };
    out.replaceChildren(h('div.tbl', {}, h('table', {}, h('thead', {}, h('tr', {}, ['Օգտանուն', 'Դեր', 'Ստեղծվել է', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, items.map((a) => h('tr', {}, h('td', {}, a.username), h('td', {}, K.select({ r: a.role }, 'r', ADMIN_ROLES.map((r) => [r, ROLE_LABEL[r]]), { onchange: (v) => act(`/team/${a.id}`, 'PUT', { role: v }) })), h('td', {}, when(a.createdAt)),
        h('td.act', {}, h('button.btn.sm', { type: 'button', onclick: () => { const p = prompt(`Նոր գաղտնաբառ «${a.username}»-ի համար (առնվազն 10 նիշ)`); if (p) act(`/team/${a.id}`, 'PUT', { password: p }); } }, 'Նոր գաղտնաբառ'),
          h('button.btn.sm.danger', { type: 'button', onclick: () => { if (confirm(`Ջնջե՞լ «${a.username}» հաշիվը։`)) act(`/team/${a.id}`, 'DELETE'); } }, 'Ջնջել'))))))),
    h('form.sform', { onsubmit: (e) => { e.preventDefault(); act('/team', 'POST', m); } }, h('h3.sub', {}, 'Նոր ադմինիստրատոր'),
      K.grid(K.row('Օգտանուն', K.input(m, 'username', { max: 40 })), K.row('Գաղտնաբառ (առնվազն 10 նիշ)', K.input(m, 'password', { type: 'password', max: 200 })), K.row('Դեր', K.select(m, 'role', ADMIN_ROLES.map((r) => [r, ROLE_LABEL[r]])))),
      h('button.btn.p.sm', { type: 'submit' }, 'Ավելացնել')));
  };
  async function act(path, method, body) { try { const d = await api(path, { method, body }); K.ok(note, 'Պահպանված է։'); draw(d.items); } catch (e) { if (e.message !== 'auth') K.showErrors(box, note, e); } }
  try { draw((await api('/team')).items); } catch (e) { if (e.message !== 'auth') K.showErrors(box, note, e); }
}
