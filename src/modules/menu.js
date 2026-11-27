// Mobile navigation: the header button opens a full-screen layer under the header (markup in each page's HTML,
// styles in mobile-menu.css). Below 1101px only; it closes itself if the viewport grows past that.
const mb = document.getElementById('mb'), mm = document.getElementById('mm');
if (mb && mm) {
  const header = document.querySelector('header'), root = document.documentElement;
  const desk = matchMedia('(min-width:1101px)');
  const RM = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const items = [...mm.querySelectorAll('a')];
  let isOpen = false;
  const label = (o) => document.documentElement.lang === 'en' ? (o ? 'Close menu' : 'Menu') : (o ? 'Փակել ընտրացանկը' : 'Ընտրացանկ');

  function setOpen(o, { focus = true } = {}) {
    if (o === isOpen) return;
    isOpen = o;
    mm.classList.toggle('open', o); mb.classList.toggle('open', o); header?.classList.toggle('mo', o);
    root.classList.toggle('mm-lock', o);
    mb.setAttribute('aria-expanded', String(o)); mb.setAttribute('aria-label', label(o));
    mm.setAttribute('aria-hidden', String(!o));
    mm.toggleAttribute('inert', !o);
    if (o) setTimeout(() => { if (isOpen) items[0]?.focus({ preventScroll: true }); }, 60);
    else if (focus) mb.focus({ preventScroll: true });
  }
  mb.setAttribute('aria-label', label(false));
  mb.addEventListener('click', () => setOpen(!isOpen));
  addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    if (e.key === 'Tab') { // keep focus inside the menu (+ its toggle button)
      const list = [mb, ...items, ...mm.querySelectorAll('button')];
      const i = list.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
      else if (!e.shiftKey && i === list.length - 1) { e.preventDefault(); list[0].focus(); }
    }
  });
  desk.addEventListener('change', (e) => { if (e.matches) setOpen(false, { focus: false }); });
  addEventListener('pageshow', (e) => { if (e.persisted && isOpen) setOpen(false, { focus: false }); });

  // in-page links: close first, then scroll to the section; other links simply navigate
  items.forEach((a) => a.addEventListener('click', (e) => {
    const href = a.getAttribute('href') || '';
    const hash = href.startsWith('#') ? href : (href.startsWith('/#') && location.pathname === '/' ? href.slice(1) : '');
    const t = hash && document.querySelector(hash);
    if (!t) { setOpen(false, { focus: false }); return; }
    e.preventDefault();
    setOpen(false, { focus: false });
    requestAnimationFrame(() => { t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' }); history.replaceState(null, '', hash); });
  }));
  new MutationObserver(() => mb.setAttribute('aria-label', label(isOpen))).observe(root, { attributes: true, attributeFilter: ['lang'] });
}
