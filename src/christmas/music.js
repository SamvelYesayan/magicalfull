// Christmas music: a single player per page (and per browser: other tabs pause when one starts),
// playlist order or shuffle, crossfade between tracks, autoplay attempt with a fallback on the first
// user interaction, remembered preferences (volume, mute, "I paused it"), and playback position kept
// across page navigation (sessionStorage). Playback stops and every resource is released on destroy().
import { texts, onLangChange } from './lang.js';

const PREF_KEY = 'mg-xmas-music', POS_KEY = 'mg-xmas-pos';
const TAB = Math.random().toString(36).slice(2);
const store = {
  get(k, s = localStorage) { try { return JSON.parse(s.getItem(k) || 'null'); } catch { return null; } },
  set(k, v, s = localStorage) { try { s.setItem(k, JSON.stringify(v)); } catch { /* private mode / storage full */ } },
};
const ICON = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  next: '<path d="M6 6l9 6-9 6z" fill="currentColor" stroke="none"/><path d="M18 6v12"/>',
  prev: '<path d="M18 6l-9 6 9 6z" fill="currentColor" stroke="none"/><path d="M6 6v12"/>',
  vol: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>',
  chev: '<path d="M6 15l6-6 6 6"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON[k]}</svg>`;

let instance = null;

/** Creates the player, or updates the existing one (keeps playing when the playlist did not change). */
export function mountMusic(cfg) {
  if (!cfg.music?.enabled || !cfg.music.tracks?.length) { destroyMusic(); return null; }
  if (instance && instance.sig === sigOf(cfg)) { instance.relabel(cfg); return instance; }
  destroyMusic();
  instance = createPlayer(cfg);
  window.__mgXmasMusic = instance; // a single audio instance per page
  return instance;
}
export function destroyMusic() { if (instance) { instance.destroy(); instance = null; delete window.__mgXmasMusic; } }
const sigOf = (cfg) => cfg.music.tracks.map((t) => t.id + ':' + t.src).join('|') + '|' + cfg.music.shuffle;

function shuffled(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function createPlayer(cfg0) {
  let cfg = cfg0, tx = texts(cfg);
  const tracks = cfg.music.tracks, sig = sigOf(cfg);
  const prefs = { vol: null, muted: false, off: false, open: false, ...(store.get(PREF_KEY) || {}) };
  const savePrefs = () => store.set(PREF_KEY, prefs);
  let volume = typeof prefs.vol === 'number' ? Math.min(1, Math.max(0, prefs.vol)) : cfg.music.volume / 100;
  const probe = new Audio(); probe.volume = .5;
  const canVolume = Math.abs(probe.volume - .5) < .01; // iOS: volume is read-only (hardware buttons only)
  const fadeMs = canVolume ? cfg.music.crossfade * 1000 : 0;

  // playlist order + restored position (same playlist, last 30 minutes)
  const saved = store.get(POS_KEY, sessionStorage);
  const fresh = saved && saved.sig === sig && Date.now() - saved.at < 30 * 60_000 && Array.isArray(saved.order) && saved.order.length === tracks.length;
  const order = fresh ? saved.order : cfg.music.shuffle ? shuffled(tracks.length) : tracks.map((_, i) => i);
  let pos = fresh ? Math.min(saved.pos, tracks.length - 1) : 0;
  const resumeAt = fresh ? saved.t || 0 : 0;

  const els = [new Audio(), new Audio()];
  els.forEach((a) => { a.preload = 'none'; a.muted = prefs.muted; a.volume = canVolume ? volume : 1; });
  let cur = 0, status = 'idle', crossing = false, failures = 0, gestureArmed = false, destroyed = false;
  const fades = new Map();
  const timers = [];
  const el = () => els[cur];
  const track = () => tracks[order[pos]];

  // ---------- UI ----------
  const root = document.createElement('div');
  root.className = 'xm-player' + (prefs.open ? ' open' : '');
  root.setAttribute('data-no-i18n', '');
  root.setAttribute('role', 'region');
  root.innerHTML = `<p class="xm-pl-tip" hidden></p>
<div class="xm-pl-bar">
  <button type="button" class="xm-pl-btn xm-pl-play">${svg('play')}</button>
  <span class="xm-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
  <span class="xm-pl-now"><span class="xm-pl-kick"></span><span class="xm-pl-title" aria-live="polite"></span></span>
  <button type="button" class="xm-pl-btn xm-pl-mute"></button>
  <button type="button" class="xm-pl-btn xm-pl-exp" aria-controls="xm-pl-more">${svg('chev')}</button>
</div>
<div class="xm-pl-more" id="xm-pl-more"><div class="xm-pl-in">
  <p class="xm-pl-attr"></p>
  <div class="xm-pl-row">
    <button type="button" class="xm-pl-btn xm-pl-prev">${svg('prev')}</button>
    <button type="button" class="xm-pl-btn xm-pl-next">${svg('next')}</button>
    <label class="xm-pl-vol"><span class="xm-sr"></span><input type="range" min="0" max="100" step="1"></label>
    <output class="xm-pl-volv"></output>
  </div>
</div></div>`;
  const $ = (s) => root.querySelector(s);
  const b = { play: $('.xm-pl-play'), next: $('.xm-pl-next'), prev: $('.xm-pl-prev'), mute: $('.xm-pl-mute'), exp: $('.xm-pl-exp') };
  const range = $('.xm-pl-vol input'), tip = $('.xm-pl-tip'), more = $('.xm-pl-more');
  if (!canVolume) { $('.xm-pl-vol').hidden = true; $('.xm-pl-volv').hidden = true; }
  document.body.appendChild(root);

  function render() {
    const { t, ui } = tx;
    const tr = track(), lang = document.documentElement.lang === 'en' ? 'en' : 'hy';
    const playing = status === 'playing' || status === 'loading';
    root.setAttribute('aria-label', ui('music'));
    root.dataset.state = status;
    b.play.innerHTML = svg(playing ? 'pause' : 'play');
    b.play.setAttribute('aria-label', playing ? ui('pause') : ui('play'));
    b.play.setAttribute('aria-pressed', String(playing));
    b.next.setAttribute('aria-label', ui('next'));
    b.prev.setAttribute('aria-label', ui('prev'));
    b.exp.setAttribute('aria-label', root.classList.contains('open') ? ui('collapse') : ui('expand'));
    b.exp.setAttribute('aria-expanded', String(root.classList.contains('open')));
    more.inert = !root.classList.contains('open');
    b.mute.innerHTML = svg(prefs.muted ? 'mute' : 'vol');
    b.mute.setAttribute('aria-label', prefs.muted ? ui('unmute') : ui('mute'));
    b.mute.setAttribute('aria-pressed', String(prefs.muted));
    $('.xm-pl-vol .xm-sr').textContent = ui('volume');
    range.value = String(Math.round(volume * 100));
    range.setAttribute('aria-valuetext', Math.round(volume * 100) + '%');
    $('.xm-pl-volv').textContent = Math.round(volume * 100) + '%';
    $('.xm-pl-kick').textContent = status === 'error' ? ui('failed') : status === 'loading' ? ui('loading') : ui('music');
    const title = tr.title[lang] || tr.title.hy;
    if ($('.xm-pl-title').textContent !== title) $('.xm-pl-title').textContent = title;
    $('.xm-pl-attr').textContent = [tr.artist, tr.attribution].filter(Boolean).join(' · ');
    void t;
  }
  function showTip(text, ms = 9000) {
    tip.textContent = text; tip.hidden = false;
    timers.push(setTimeout(() => { tip.hidden = true; }, ms));
  }

  // ---------- engine ----------
  function fade(a, to, ms, done) {
    clearInterval(fades.get(a));
    if (!canVolume || ms <= 0) { a.volume = canVolume ? to : 1; fades.delete(a); done?.(); return; }
    const from = a.volume, t0 = performance.now();
    fades.set(a, setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      a.volume = Math.min(1, Math.max(0, from + (to - from) * k));
      if (k >= 1) { clearInterval(fades.get(a)); fades.delete(a); done?.(); }
    }, 40));
  }
  function load(a, i, at = 0) {
    const tr = tracks[order[i]];
    if (a.dataset.src !== tr.src) { a.src = tr.src; a.dataset.src = tr.src; a.preload = 'auto'; }
    if (at > 0) {
      const seek = () => { try { a.currentTime = at; } catch { /* not seekable yet */ } };
      if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, { once: true });
    }
  }
  function setMediaSession() {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const tr = track(), lang = document.documentElement.lang === 'en' ? 'en' : 'hy';
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: tr.title[lang] || tr.title.hy, artist: tr.artist || 'MAGICAL', album: 'MAGICAL · 2027' });
      navigator.mediaSession.playbackState = status === 'playing' ? 'playing' : 'paused';
    } catch { /* unsupported */ }
  }
  async function start(at = 0) {
    if (destroyed) return;
    const a = el();
    load(a, pos, at);
    status = 'loading'; render();
    a.volume = canVolume && fadeMs ? 0 : canVolume ? volume : 1;
    try {
      await a.play();
      if (destroyed) { a.pause(); return; }
      status = 'playing'; failures = 0;
      fade(a, volume, Math.min(fadeMs, 1500));
      channel?.postMessage({ type: 'play', tab: TAB });
      setMediaSession();
      render();
    } catch (e) {
      if (destroyed) return;
      if (e && e.name === 'NotAllowedError') { status = 'blocked'; render(); armGesture(); showTip(tx.ui('tapToPlay')); }
      else if (e && e.name === 'AbortError') { /* superseded by another play/pause */ }
      else onError();
    }
  }
  function stop(userAction) {
    if (userAction) { prefs.off = true; savePrefs(); }
    const a = el();
    status = 'paused'; render(); setMediaSession();
    fade(a, 0, canVolume ? 300 : 0, () => a.pause());
    if (!canVolume) a.pause();
  }
  function go(step, { manual = true } = {}) {
    const wasPlaying = status === 'playing' || status === 'loading';
    const nextPos = (pos + step + tracks.length) % tracks.length;
    if (!wasPlaying) { pos = nextPos; el().pause(); el().removeAttribute('src'); delete el().dataset.src; render(); savePos(); return; }
    crossTo(nextPos, manual ? Math.min(fadeMs, 1200) : fadeMs);
  }
  function crossTo(nextPos, ms) {
    if (crossing) return;
    crossing = true;
    const old = el();
    cur = 1 - cur; pos = nextPos;
    fade(old, 0, ms, () => { old.pause(); old.removeAttribute('src'); delete old.dataset.src; old.load(); crossing = false; });
    start(0);
    savePos();
  }
  function onError() {
    failures++;
    if (failures >= tracks.length) { status = 'error'; render(); return; }
    crossing = false;
    pos = (pos + 1) % tracks.length;
    start(0);
  }
  els.forEach((a) => {
    a.addEventListener('timeupdate', () => {
      if (a !== el() || status !== 'playing' || crossing || !fadeMs || tracks.length < 2) return;
      if (a.duration && Number.isFinite(a.duration) && a.duration - a.currentTime <= fadeMs / 1000) crossTo((pos + 1) % tracks.length, fadeMs);
    });
    a.addEventListener('ended', () => {
      if (a !== el() || destroyed) return;
      if (tracks.length === 1) { a.currentTime = 0; a.play().catch(() => {}); return; }
      crossing = false;
      pos = (pos + 1) % tracks.length;
      start(0);
    });
    a.addEventListener('error', () => { if (a === el() && a.dataset.src && (status === 'playing' || status === 'loading')) onError(); });
    a.addEventListener('waiting', () => { if (a === el() && status === 'playing') { root.dataset.state = 'loading'; } });
    a.addEventListener('playing', () => { if (a === el()) root.dataset.state = 'playing'; });
  });

  // autoplay fallback: the first real interaction anywhere on the page (outside the player) starts the music
  const GESTURES = ['pointerup', 'keydown', 'touchend'];
  function onGesture(e) {
    if (root.contains(e.target)) return; // the player's own buttons decide themselves
    disarm();
    if (!prefs.off && status === 'blocked') start(el().currentTime || 0);
  }
  function armGesture() { if (gestureArmed) return; gestureArmed = true; GESTURES.forEach((g) => document.addEventListener(g, onGesture, true)); }
  function disarm() { if (!gestureArmed) return; gestureArmed = false; GESTURES.forEach((g) => document.removeEventListener(g, onGesture, true)); }

  // only one tab plays at a time
  let channel = null;
  try { channel = new BroadcastChannel('mg-xmas-music'); channel.onmessage = (e) => { if (e.data?.type === 'play' && e.data.tab !== TAB && status === 'playing') { el().pause(); status = 'paused'; render(); } }; } catch { /* not supported */ }

  function savePos() {
    const a = el();
    store.set(POS_KEY, { sig, order, pos, t: a.currentTime || 0, playing: status === 'playing' || status === 'loading', at: Date.now() }, sessionStorage);
  }
  const posTimer = setInterval(() => { if (status === 'playing') savePos(); }, 4000);
  const onHide = () => savePos();
  addEventListener('pagehide', onHide);

  // ---------- controls ----------
  b.play.addEventListener('click', () => {
    disarm(); tip.hidden = true;
    if (status === 'playing' || status === 'loading') stop(true);
    else {
      prefs.off = false;
      if (prefs.muted) { prefs.muted = false; els.forEach((a) => { a.muted = false; }); }
      savePrefs(); failures = 0;
      start(el().currentTime || 0);
    }
  });
  b.next.addEventListener('click', () => go(1));
  b.prev.addEventListener('click', () => { const a = el(); if (a.currentTime > 4 && status === 'playing') { a.currentTime = 0; return; } go(-1); });
  b.mute.addEventListener('click', () => { prefs.muted = !prefs.muted; els.forEach((a) => { a.muted = prefs.muted; }); savePrefs(); render(); });
  b.exp.addEventListener('click', () => { root.classList.toggle('open'); prefs.open = root.classList.contains('open'); savePrefs(); render(); });
  range.addEventListener('input', () => {
    volume = Number(range.value) / 100; prefs.vol = volume;
    if (prefs.muted && volume > 0) { prefs.muted = false; els.forEach((a) => { a.muted = false; }); }
    if (!crossing) { clearInterval(fades.get(el())); fades.delete(el()); el().volume = volume; }
    savePrefs(); render();
  });
  if ('mediaSession' in navigator) {
    const set = (k, fn) => { try { navigator.mediaSession.setActionHandler(k, fn); } catch { /* unsupported action */ } };
    set('play', () => b.play.click()); set('pause', () => b.play.click()); set('nexttrack', () => go(1)); set('previoustrack', () => go(-1));
  }
  const stopLang = onLangChange(() => { render(); setMediaSession(); });

  render();
  // autoplay attempt: never for visitors who muted or paused the music before
  if (cfg.music.autoplay && !prefs.off && !prefs.muted && (!fresh || saved.playing !== false)) start(resumeAt);
  else { load(el(), pos, resumeAt); status = 'paused'; render(); }

  return {
    sig,
    relabel(c) { cfg = c; tx = texts(c); render(); },
    destroy() {
      destroyed = true;
      disarm(); stopLang();
      clearInterval(posTimer); timers.forEach(clearTimeout);
      fades.forEach((id) => clearInterval(id)); fades.clear();
      removeEventListener('pagehide', onHide);
      try { channel?.close(); } catch { /* closed */ }
      els.forEach((a) => { a.pause(); a.removeAttribute('src'); a.load(); });
      if ('mediaSession' in navigator) {
        try { navigator.mediaSession.metadata = null; ['play', 'pause', 'nexttrack', 'previoustrack'].forEach((k) => navigator.mediaSession.setActionHandler(k, null)); } catch { /* unsupported */ }
      }
      root.remove();
    },
  };
}
