// Light snowfall on one canvas. It is drawn BEHIND the content (z-index -1) and only in the opening area of a page:
// inside the seasonal hero on the home page, or across the first screen on inner pages. It never covers navigation,
// text, buttons or forms, has pointer-events:none, runs at ~30 fps, pauses off-screen / in hidden tabs, and is never
// started with prefers-reduced-motion.
export function mountSnow({ intensity = 55, pointer = true, reduced = false, container = null } = {}) {
  if (reduced || intensity <= 0) return () => {};
  const cv = document.createElement('canvas');
  cv.className = 'xm-snow' + (container ? '' : ' xm-snow-top');
  cv.setAttribute('aria-hidden', 'true');
  const ctx = cv.getContext && cv.getContext('2d');
  if (!ctx) return () => {};
  (container || document.body).prepend(cv);

  const small = matchMedia('(max-width: 760px)').matches;
  const lowPower = (navigator.hardwareConcurrency || 4) <= 4 || small;
  const dpr = Math.min(devicePixelRatio || 1, lowPower ? 1 : 1.5);
  let W = 0, H = 0, flakes = [], raf = 0, last = 0, wind = 0, windTarget = 0, onScreen = true;

  // two soft flake sprites (small / larger), drawn once
  const sprites = [1.6, 2.8].map((r) => {
    const c = document.createElement('canvas'), s = Math.ceil(r * 2 * dpr) + 2;
    c.width = c.height = s;
    const g = c.getContext('2d'), m = s / 2, grd = g.createRadialGradient(m, m, 0, m, m, m);
    grd.addColorStop(0, 'rgba(255,255,255,.95)'); grd.addColorStop(.5, 'rgba(236,240,255,.5)'); grd.addColorStop(1, 'rgba(236,240,255,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(m, m, m, 0, Math.PI * 2); g.fill();
    return c;
  });
  const make = (top) => {
    const k = Math.random() < .75 ? 0 : 1;
    return { x: Math.random() * W, y: top ? -8 * dpr : Math.random() * H, k, s: .7 + Math.random() * .5, vy: (.22 + k * .2 + Math.random() * .2) * dpr, sw: Math.random() * Math.PI * 2, swv: .004 + Math.random() * .008, a: .25 + k * .2 + Math.random() * .25 };
  };
  function resize() {
    const r = cv.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    W = cv.width = Math.round(w * dpr); H = cv.height = Math.round(h * dpr);
    const cap = small ? 40 : lowPower ? 70 : 110;
    const n = Math.round(Math.min(cap, (w * h) / 14000) * Math.min(1, intensity / 100));
    while (flakes.length < n) flakes.push(make(false));
    flakes.length = n;
  }
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (t - last < 33) return;
    last = t;
    wind += (windTarget - wind) * .02;
    ctx.clearRect(0, 0, W, H);
    for (const f of flakes) {
      f.sw += f.swv; f.y += f.vy;
      f.x += Math.sin(f.sw) * .3 * dpr + wind * (f.k + 1) * .4;
      if (f.y > H + 8) Object.assign(f, make(true));
      if (f.x > W + 8) f.x = -6; else if (f.x < -8) f.x = W + 6;
      const sp = sprites[f.k], size = sp.width * f.s;
      ctx.globalAlpha = f.a;
      ctx.drawImage(sp, f.x - size / 2, f.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }
  const run = () => { if (!raf && onScreen && !document.hidden) raf = requestAnimationFrame(frame); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.hidden ? stop() : run());
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; onScreen ? run() : stop(); }) : null;
  io?.observe(cv);
  let rt = 0;
  const onResize = () => { clearTimeout(rt); rt = setTimeout(resize, 150); };
  const onMove = (e) => { windTarget = ((e.clientX / innerWidth) - .5) * .7; };
  resize();
  run();
  addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVis);
  const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
  if (pointer && fine) addEventListener('pointermove', onMove, { passive: true });

  return () => {
    stop(); io?.disconnect(); clearTimeout(rt);
    removeEventListener('resize', onResize);
    removeEventListener('pointermove', onMove);
    document.removeEventListener('visibilitychange', onVis);
    cv.remove();
  };
}
