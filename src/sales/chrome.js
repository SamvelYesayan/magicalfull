// Header / mobile menu / footer behaviour shared by the sales pages. The markup is static in each HTML file
// (same header as the home page); this marks the current page and wires the existing mobile menu module.
import '../modules/menu.js';

export function mountChrome(active) {
  document.querySelectorAll(`[data-nav-key="${active}"]`).forEach((a) => { a.setAttribute('aria-current', 'page'); a.classList.add('cur'); });
  const hd = document.querySelector('header');
  const onScroll = () => hd?.classList.toggle('sc', scrollY > 20);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  const y = document.getElementById('yr');
  if (y) y.textContent = String(new Date().getFullYear());
}
