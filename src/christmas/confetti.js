// Short, restrained confetti burst (champagne, gold, white) on a temporary canvas that removes itself.
const COLORS = ['#e8d3a8', '#f6ead0', '#ffffff', '#c9a96e', '#a78bfa'];
let active = 0;

export function confetti({ x = innerWidth / 2, y = innerHeight / 2, count, spread = 1 } = {}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || active > 2) return;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext && cv.getContext('2d');
  if (!ctx) return;
  active++;
  cv.className = 'xm-confetti';
  cv.setAttribute('aria-hidden', 'true');
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  document.body.appendChild(cv);
  const n = count || (innerWidth < 700 ? 40 : 70);
  const parts = Array.from({ length: n }, () => {
    const a = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.1 * spread, v = (6 + Math.random() * 9) * dpr;
    return { x: x * dpr, y: y * dpr, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3, w: (4 + Math.random() * 6) * dpr, h: (2 + Math.random() * 4) * dpr, c: COLORS[(Math.random() * COLORS.length) | 0], round: Math.random() < .25, life: 0 };
  });
  const t0 = performance.now();
  let raf = 0;
  const step = (t) => {
    const age = t - t0;
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.vx *= .985; p.vy = p.vy * .985 + .32 * dpr; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.globalAlpha = Math.max(0, 1 - age / 2800);
      ctx.fillStyle = p.c;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.h * .7, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)) + .5);
      ctx.restore();
    }
    if (age < 2800) raf = requestAnimationFrame(step); else { cv.remove(); active--; }
  };
  raf = requestAnimationFrame(step);
  return () => { cancelAnimationFrame(raf); if (cv.isConnected) { cv.remove(); active--; } };
}
