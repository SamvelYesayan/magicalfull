// "Constellation tree": a slowly turning spiral of light points (two garlands + ornaments) on a canvas.
// Technology meets Christmas: it reads as a network of nodes and as a Christmas tree at the same time.
// Interactive (optional): points brighten near the pointer; clicking/tapping lights ornaments and sends sparks.
// Paused when off-screen or when the tab is hidden; a single static frame with prefers-reduced-motion.
const PAL = {
  gold: [246, 222, 170], champagne: [232, 201, 138], white: [255, 248, 236], red: [222, 96, 118], ice: [190, 210, 255],
};

function glowSprite(rgb, dpr) {
  const s = Math.ceil(40 * dpr), c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d'), m = s / 2, grd = g.createRadialGradient(m, m, 0, m, m, m);
  grd.addColorStop(0, `rgba(${rgb},1)`); grd.addColorStop(.12, `rgba(${rgb},.9)`); grd.addColorStop(.32, `rgba(${rgb},.28)`); grd.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  return c;
}

export function mountTree(canvas, { interactive = true, pointer = true, reduced = false, animate = true, onSurprise = () => {}, onLayout = () => {} } = {}) {
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return { destroy() {}, celebrate() {} };
  const small = matchMedia('(max-width: 760px)').matches;
  const dpr = Math.min(devicePixelRatio || 1, small ? 1.5 : 2);
  const sprites = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, glowSprite(v.join(','), dpr)]));
  const still = reduced || !animate;

  // geometry is rebuilt on resize
  let W = 0, H = 0, cx = 0, top = 0, bottom = 0, R = 0;
  const N = small ? 56 : 78;
  const helix = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    helix.push({ t, a: t * Math.PI * 2 * 4.2, c: 'gold' }, { t, a: t * Math.PI * 2 * 4.2 + Math.PI, c: i % 7 === 3 ? 'red' : 'white' });
  }
  const orn = Array.from({ length: small ? 18 : 28 }, (_, i) => {
    const t = .12 + Math.sqrt(Math.random()) * .84;
    return { t, a: Math.random() * Math.PI * 2, rf: .55 + Math.random() * .4, c: ['red', 'champagne', 'white', 'red', 'ice'][i % 5], ph: Math.random() * 6.28, sp: .8 + Math.random() * 1.6, lit: false };
  });
  const sparks = [];
  let rot = 0, raf = 0, last = 0, visible = true, px = -1e4, py = -1e4, boost = 0, litCount = 0, celebrated = false;

  function layout() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = canvas.width = Math.round(r.width * dpr); H = canvas.height = Math.round(r.height * dpr);
    cx = W / 2; top = H * .1; bottom = H * .8; R = Math.min(W * .36, (bottom - top) * .4);
    onLayout({ x: r.width / 2, y: (top / dpr) - 4 });
    if (still) draw(performance.now());
  }
  const pos = (t, a, rf = 1) => {
    const y = top + t * (bottom - top), rr = R * Math.pow(t, .95) * rf, ang = a + rot;
    return { x: cx + Math.sin(ang) * rr, y: y + Math.cos(ang) * rr * .12, z: Math.cos(ang) };
  };
  function dot(sp, x, y, size, alpha) {
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(sp, x - size / 2, y - size / 2, size, size);
  }
  function draw(now) {
    ctx.clearRect(0, 0, W, H);
    const s = now / 1000;
    // trunk + base glow
    ctx.globalCompositeOperation = 'source-over';
    // soft elliptical light under the tree (an ellipse, so the glow never shows a hard rectangular edge)
    ctx.save(); ctx.translate(cx, bottom + 6 * dpr); ctx.scale(1, .18);
    const base = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.1);
    base.addColorStop(0, 'rgba(230,207,159,.16)'); base.addColorStop(1, 'rgba(230,207,159,0)');
    ctx.fillStyle = base; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, 0, R * 1.1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.globalCompositeOperation = 'lighter';
    // garland lines
    ctx.lineWidth = .9 * dpr;
    for (const strand of [0, 1]) {
      let prev = null;
      for (let i = strand; i < helix.length; i += 2) {
        const p = helix[i], q = pos(p.t, p.a);
        if (prev) {
          ctx.strokeStyle = strand ? 'rgba(255,240,220,1)' : 'rgba(232,201,138,1)';
          ctx.globalAlpha = .07 + Math.max(0, (prev.z + q.z) / 2) * .22 + boost * .2;
          ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
        prev = q;
      }
    }
    const near = (x, y) => (pointer ? Math.max(0, 1 - Math.hypot(x - px, y - py) / (70 * dpr)) : 0);
    for (const p of helix) {
      const q = pos(p.t, p.a), d = (q.z + 1) / 2, n = near(q.x, q.y);
      const tw = still ? .8 : .7 + .3 * Math.sin(s * 2.2 + p.t * 30);
      dot(sprites[p.c], q.x, q.y, (7 + d * 9) * dpr * (1 + n * .9 + boost * .5), (.18 + d * .7) * tw + n * .5 + boost * .3);
    }
    for (const o of orn) {
      const q = pos(o.t, o.a, o.rf), d = (q.z + 1) / 2, n = near(q.x, q.y);
      const tw = still ? .85 : .55 + .45 * Math.sin(s * o.sp + o.ph);
      const lit = o.lit ? 1 : 0;
      dot(sprites[o.c], q.x, q.y, (12 + d * 12 + lit * 16) * dpr * (1 + n * .8 + boost * .6), (.25 + d * .65) * tw + lit * .5 + n * .6 + boost * .4);
    }
    // sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const k = sparks[i];
      k.x += k.vx; k.y += k.vy; k.vy += .05 * dpr; k.life -= 1;
      if (k.life <= 0) { sparks.splice(i, 1); continue; }
      dot(sprites[k.c], k.x, k.y, 8 * dpr * (k.life / 40 + .3), k.life / 40);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
  function frame(t) {
    raf = 0;
    if (!visible || document.hidden) return;
    raf = requestAnimationFrame(frame);
    if (t - last < 33) return;
    const dt = Math.min(100, t - last); last = t;
    rot += dt * .00018;
    boost = Math.max(0, boost - dt / 2200);
    draw(t);
  }
  const run = () => { if (!still && !raf && visible && !document.hidden) raf = requestAnimationFrame(frame); };
  // short animation burst even in still mode, so clicks give feedback without continuous motion
  const kick = () => { if (still) { draw(performance.now()); } else run(); };

  function burst(x, y, n = 18, colors = ['gold', 'white', 'red', 'champagne']) {
    if (still) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (1 + Math.random() * 2.6) * dpr;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - dpr, life: 26 + Math.random() * 18, c: colors[i % colors.length] });
    }
  }
  function celebrate() {
    boost = 1;
    for (const o of orn) o.lit = true;
    burst(cx, top, 46, ['gold', 'champagne', 'white']);
    kick();
  }
  const toLocal = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; };
  function onClick(e) {
    const [x, y] = toLocal(e);
    let best = null, bd = 46 * dpr;
    for (const o of orn) { const q = pos(o.t, o.a, o.rf), d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = o; } }
    if (best && !best.lit) { best.lit = true; litCount++; }
    burst(x, y);
    boost = Math.max(boost, .35);
    if (!celebrated && litCount >= Math.min(6, orn.length)) { celebrated = true; celebrate(); onSurprise(); }
    kick();
  }
  const onMove = (e) => { [px, py] = toLocal(e); };
  const onLeave = () => { px = py = -1e4; };

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : null;
  ro ? ro.observe(canvas) : addEventListener('resize', layout);
  const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); }) : null;
  io?.observe(canvas);
  const onVis = () => run();
  document.addEventListener('visibilitychange', onVis);
  if (interactive) {
    canvas.addEventListener('click', onClick);
    if (pointer && matchMedia('(hover:hover) and (pointer:fine)').matches) { canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerleave', onLeave); }
  }
  layout();
  run();

  return {
    celebrate,
    destroy() {
      cancelAnimationFrame(raf); raf = 0; visible = false;
      ro?.disconnect(); io?.disconnect();
      if (!ro) removeEventListener('resize', layout);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('click', onClick); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerleave', onLeave);
    },
  };
}
