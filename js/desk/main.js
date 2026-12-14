// Desk orchestrator: boots support detection, data, panel and scene, and exposes window.__desk.
import { detectSupport } from './support.js';
import { loadProjects } from './projects.js';
import { parsePath, pathFor } from './router.js';
import { formatClock } from './clock.js';
import { createLogin } from './login.js';
import { createPanel } from './panel.js';
import { createDeskScene } from './scene/index.js';
import { createWindows } from './windows.js';
import { createSound } from './sound.js';

const root = document.documentElement;
const $ = (id) => document.getElementById(id);

const st = { mode: 'fallback', hover: null };
let scene = null;
let projects = [];
let panel = null;
let windows = null;
let sound = null;
let login = null;
let ejecting = null;
let pushed = false; // the current history entry was pushed by us (so Back undoes it)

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

// After-close work only. Runs from the `desk:window-closed` event; never calls windows.close().
function afterClose() {
  resetUrl();
  if (!scene || !scene.loaded) return ejecting ?? Promise.resolve();
  ejecting ??= scene.eject().finally(() => { ejecting = null; });
  sound?.play('eject');
  return ejecting;
}

// Back to '/': undo our own pushState with history.back(), otherwise replace (so Back never reopens the post).
function resetUrl() {
  if (parsePath(location.pathname).view !== 'post') { pushed = false; return; }
  if (pushed) { pushed = false; history.back(); } else history.replaceState(null, '', pathFor(null));
}

// No-op in fallback mode (the listing links are plain anchors) and for unknown slugs.
async function open(slug, { fromPop = false } = {}) {
  if (!scene || !projects.some((p) => p.slug === slug)) return;
  if (windows.current?.slug === slug && scene.loaded === slug) return;
  const dockOpen = windows.current && windows.current.kind !== 'post';
  if (dockOpen) windows.close(); // ejects nothing (no tape) and leaves the URL alone
  await scene.insert(slug);
  sound?.play('insert');
  await windows.openPost(slug);
  const path = pathFor(slug);
  if (fromPop) { pushed = true; return; }
  if (location.pathname === path) return;
  if (pushed && parsePath(location.pathname).view === 'post') history.replaceState({ slug }, '', path); // post to post: one entry
  else { history.pushState({ slug }, '', path); pushed = true; }
}

async function close() {
  const had = !!windows?.current;
  windows?.close(); // fires desk:window-closed, which runs afterClose()
  if (!had) await afterClose(); // a loaded cassette with no open window
  else await ejecting;
}

async function openDock(name) {
  if (!windows) return;
  if (windows.current?.kind === 'post') await close(); // a dock window replaces the post: eject and reset the URL
  await windows.openDock(name);
}

function hover(slug) {
  const next = slug ?? null;
  if (next && next !== st.hover) sound?.play('hover');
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
    mute.setAttribute('aria-label', sound.muted ? 'Sound off, turn on' : 'Sound on, turn off');
    mute.classList.toggle('is-muted', sound.muted);
  };
  paintMute();
  dock.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-dock]');
    if (!b || !dock.contains(b)) return;
    const name = b.dataset.dock;
    if (name === 'eject') close();
    else if (name === 'mute') { sound.setMuted(!sound.muted); sound.unlock().catch(() => {}); paintMute(); }
    else if (name === 'about' || name === 'contact' || name === 'resume') openDock(name);
  });
}

async function boot() {
  // N1: if the head-script watchdog already gave up (slow module load), stay on the plain listing. The login must
  // not come back over it, so nothing below runs. Chosen over a dynamic import because it also keeps three.js
  // and the scene from starting at all once the visitor is already reading the list.
  if (window.__deskGaveUp) { st.mode = 'fallback'; return; }
  login = createLogin({ root: $('login'), onUnlock: () => { sound?.unlock().catch(() => {}); } });
  const support = detectSupport(window);
  if (support.webgl2) root.classList.add('desk-on'); // before any await: the listing never flashes
  try {
    sound = createSound();
    windows = createWindows({ root: $('windows') });
    panel = createPanel({ root: $('panel'), imageUrl: '/assets/desk/panel.jpg' });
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
    const made = await createDeskScene({
      container: $('scene'),
      projects,
      quality: support.quality,
      reducedMotion: support.reducedMotion,
      onProgress: (p) => login.setProgress(p),
    });
    if (window.__deskGaveUp) { made.dispose?.(); return toFallback(); } // watchdog fired while loading
    scene = made;
    scene.on('hover', (slug) => hover(slug));
    scene.on('select', (slug) => open(slug));
    st.mode = 'scene';
    login.setReady();
    if (history.state?.slug) open(history.state.slug, { fromPop: true }); // Back/Forward restore
  } catch (e) {
    console.warn('desk: scene failed, using fallback', e);
    scene = null;
    toFallback();
  }
}

window.addEventListener('popstate', () => {
  const r = parsePath(location.pathname);
  if (r.view === 'post') { open(r.slug, { fromPop: true }); return; }
  pushed = false; // we are now before our own entry
  // Only a post (or a loaded tape) belongs to history; a dock window opened meanwhile stays.
  if (windows?.current?.kind === 'post' || scene?.loaded) close();
});
$('windows')?.addEventListener('desk:window-closed', () => { afterClose(); });

window.__desk = {
  ready: boot().catch((e) => { console.warn('desk: boot failed', e); toFallback(); }),
  state: () => ({ login: login?.isShown ? 'shown' : 'hidden', mode: st.mode, hover: st.hover, loaded: scene ? scene.loaded : null, window: windowName() }),
  async unlock() { if (login?.isShown) login.unlock(); else await sound?.unlock(); },
  hover,
  open,
  close,
};

