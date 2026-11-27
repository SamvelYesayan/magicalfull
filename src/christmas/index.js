// Christmas Mode layer (loaded on demand by boot.js only while the mode is active).
// mount(cfg) adds every enabled feature; unmount() removes all of them (nodes, classes, timers, listeners,
// canvases, audio) so the site is exactly back to its regular appearance.
import './christmas.css';
import { mountSnow } from './snow.js';
import { mountHero } from './hero.js';
import { mountLights, mountLogo, mountFooter, mountPromo, mountPreviewBadge, mountFormCelebration } from './decor.js';
import { mountMusic, destroyMusic } from './music.js';

const root = document.documentElement;
let cleanups = [];
const CLASSES = ['xmas', 'xm-home', 'xm-inner', 'xm-quiet', 'xm-noanim', 'xm-nolights'];

export function mount(cfg, { page = 'home' } = {}) {
  unmount({ keepMusic: true });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
  const v = cfg.visual, home = page === 'home';
  if (page === 'quiet') { // order form: no decoration at all, only the music player keeps playing across pages
    root.classList.add('xmas', 'xm-quiet');
    const add0 = (fn) => { try { const c = fn(); if (typeof c === 'function') cleanups.push(c); } catch (e) { console.warn('[christmas]', e); } };
    add0(() => mountPreviewBadge(cfg));
    add0(() => { mountMusic(cfg); });
    return;
  }
  root.classList.add('xmas', home ? 'xm-home' : 'xm-inner');
  if (!v.animations) root.classList.add('xm-noanim');
  const add = (fn) => { try { const c = fn(); if (typeof c === 'function') cleanups.push(c); } catch (e) { console.warn('[christmas]', e); } };

  add(() => mountPreviewBadge(cfg));
  if (v.lights) add(mountLights); else root.classList.add('xm-nolights');
  if (v.festiveLogo) add(mountLogo);
  if (home) {
    add(() => mountPromo(cfg));
    add(() => mountHero(cfg, { reduced, fine, snow: v.snow ? { intensity: v.snowIntensity, pointer: cfg.interactive.pointer, reduced: reduced || !v.animations } : null }));
    add(() => mountFooter(cfg));
    add(() => mountFormCelebration(cfg));
  }
  if (v.snow && !home) add(() => mountSnow({ intensity: Math.round(v.snowIntensity * .6), pointer: cfg.interactive.pointer, reduced: reduced || !v.animations }));
  add(() => { mountMusic(cfg); });
}

export function unmount({ keepMusic = false } = {}) {
  const list = cleanups; cleanups = [];
  list.reverse().forEach((c) => { try { c(); } catch { /* keep removing the rest */ } });
  if (!keepMusic) destroyMusic();
  root.classList.remove(...CLASSES);
}
