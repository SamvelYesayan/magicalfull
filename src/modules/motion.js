// Header state on scroll (hairline once the page has moved). Everything else that used to live here —
// star field, cursor glow, magnetic buttons, card tilt, parallax and the progress bar — was removed in the
// 2026-11 design cleanup: decoration without a purpose, and a constant source of repaints.
const hd = document.querySelector('header');
let tk = 0;
const on = () => { tk = 0; hd?.classList.toggle('sc', scrollY > 8); };
addEventListener('scroll', () => { if (!tk) tk = requestAnimationFrame(on); }, { passive: true });
on();
