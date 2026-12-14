// Desk orchestrator: boots support detection, data, panel and scene, and exposes window.__desk.
import { detectSupport } from './support.js';
import { loadProjects } from './projects.js';
import { parsePath, pathFor } from './router.js';
import { formatClock } from './clock.js';
import { createLogin } from './login.js';
import { createPanel } from './panel.js';
import { createWindows } from './windows.js';
import { createSound } from './sound.js';
import { createNav } from './nav.js';

const root = document.documentElement;
const $ = (id) => document.getElementById(id);

// The scene module pulls in three.js (~1.3 MB to parse and run). It is imported dynamically, only after the browser reports first-contentful-paint (the login),
// so a slow CPU paints the login first instead of blocking on the module graph (measured with 4x CPU throttling, see the task-10a report).
// The wait is capped for browsers without paint timing and for hidden tabs, which never get a frame.
function afterFirstPaint(capMs = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(t); obs?.disconnect(); setTimeout(resolve, 0); };
    const t = setTimeout(finish, capMs);
    let obs = null;
    try {
      obs = new PerformanceObserver((l) => { if (l.getEntries().some((e) => e.name === 'first-contentful-paint')) finish(); });
      obs.observe({ type: 'paint', buffered: true });
    } catch { finish(); }
  });
}

const st = { mode: 'fallback', hover: null };
let scene = null;
let projects = [];
let panel = null;
let windows = null;
let sound = null;
let login = null;
let nav = null;

function windowName() {
  const c = windows?.current;
  return c ? (c.slug ?? c.kind) : null;
}

function paintClock() {
  const el = $('clock');
  if (!el) return;
  const c = formatClock(new Date());
  el.querySelector('.clock-time').textContent = c.time;
  el.querySelector('.clock-date').textContent = c.date;
}

function toFallback() {
  root.classList.remove('desk-on', 'desk-login');
  try { login?.setFailed(); } catch { /* classes already cleared */ }
  st.mode = 'fallback';
}

function hover(slug) {
  const next = slug ?? null;
  st.hover = next;
  if (scene) scene.setHover(st.hover);
  panel?.showProject(projects.find((p) => p.slug === st.hover) ?? null);
}

function wireDock() {
  const dock = $('dock');
  if (!dock) return;
  const mute = dock.querySelector('[data-dock="mute"]');
  const paintMute = () => {
    if (!mute || !sound) return;
    mute.setAttribute('aria-pressed', String(sound.muted));
    mute.classList.toggle('is-muted', sound.muted);
  };
  paintMute();
  dock.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-dock]');
    if (!b || !dock.contains(b)) return;
    const name = b.dataset.dock;
    if (name === 'eject') nav.close();
    else if (name === 'mute') { sound.setMuted(!sound.muted); sound.unlock().catch(() => {}); paintMute(); }
    else if (name === 'about' || name === 'contact' || name === 'resume') nav.openDock(name, b);
  });
}

// While a window is open it covers the scene: tell the scene so it stops rendering continuously.
function watchCover() {
  const w = $('windows');
  if (!w || !scene?.setCovered) return;
  const sync = () => scene?.setCovered(!!w.querySelector('.win:not(.out)'));
  new MutationObserver(sync).observe(w, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  sync();
}

async function boot() {
  // N1: if the head-script watchdog already gave up (slow module load), stay on the plain listing. The login must
  // not come back over it, so nothing below runs. Chosen over a dynamic import because it also keeps three.js
  // and the scene from starting at all once the visitor is already reading the list.
  if (window.__deskGaveUp) { st.mode = 'fallback'; return; }
  login = createLogin({ root: $('login'), onUnlock: () => { sound?.unlock().catch(() => {}); } });
  if (!login.isShown) { // login skipped (repeat visit): the first real gesture anywhere unlocks audio
    const once = () => { document.removeEventListener('pointerdown', once, true); document.removeEventListener('keydown', once, true); sound?.unlock().catch(() => {}); };
    document.addEventListener('pointerdown', once, true);
    document.addEventListener('keydown', once, true);
  }
  const support = detectSupport(window);
  if (support.webgl2) root.classList.add('desk-on'); // before any await: the listing never flashes
  try {
    sound = createSound();
    windows = createWindows({ root: $('windows') });
    nav = createNav({ scene: () => scene, projects: () => projects, windows, sound, hist: history, loc: location });
    panel = createPanel({ root: $('panel'), imageUrl: '/assets/desk/tokyo-night.jpg' });
    wireDock();
    paintClock();
    setInterval(paintClock, 1000);
  } catch (e) {
    console.warn('desk: setup failed, using fallback', e);
    return toFallback();
  }

  if (!support.webgl2) return toFallback();

  try {
    projects = await loadProjects();
    if (!projects.length) throw new Error('no projects');
  } catch (e) {
    console.warn('desk: projects unavailable, using fallback', e);
    return toFallback();
  }

  try {
    await afterFirstPaint();
    const { createDeskScene } = await import('./scene/index.js');
    const made = await createDeskScene({
      container: $('scene'),
      projects,
      quality: support.quality,
      reducedMotion: support.reducedMotion,
      onProgress: (p) => login.setProgress(p),
    });
    if (window.__deskGaveUp) { made.dispose?.(); return toFallback(); } // watchdog fired while loading
    scene = made;
    watchCover();
    // Only a user hover (pointer or keyboard focus onto a different cassette) ticks; window.__desk.hover() is silent.
    scene.on('hover', (slug) => { if (slug && slug !== st.hover) sound?.play('hover'); hover(slug); });
    scene.on('select', (slug, info) => nav.open(slug, { source: info?.source }));
    st.mode = 'scene';
    login.setReady();
    // A '/' entry that still carries {slug} (restored session history or a reload) reopens that post.
    if (history.state?.slug && parsePath(location.pathname).view === 'home') nav.open(history.state.slug, { restore: true });
  } catch (e) {
    console.warn('desk: scene failed, using fallback', e);
    scene = null;
    toFallback();
  }
}

window.addEventListener('popstate', () => { nav?.popstate(); });
$('windows')?.addEventListener('desk:window-closed', () => { nav?.afterClose(); });
// Esc during an insert (no window yet). When a window is open its own Esc handler runs after this and wins.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') nav?.escape(); });

window.__desk = {
  ready: boot().catch((e) => { console.warn('desk: boot failed', e); toFallback(); }),
  state: () => ({ login: login?.isShown ? 'shown' : 'hidden', mode: st.mode, hover: st.hover, loaded: scene ? scene.loaded : null, window: windowName() }),
  async unlock() { if (login?.isShown) login.unlock(); else await sound?.unlock(); },
  hover,
  open: (slug) => nav?.open(slug),
  close: () => nav?.close(),
};

