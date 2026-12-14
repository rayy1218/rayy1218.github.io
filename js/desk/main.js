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
  if (location.pathname !== '/' && parsePath(location.pathname).view === 'post') {
    history.pushState(null, '', pathFor(null));
  }
  if (!scene || !scene.loaded) return ejecting ?? Promise.resolve();
  ejecting ??= scene.eject().finally(() => { ejecting = null; });
  return ejecting;
}

// No-op in fallback mode (the listing links are plain anchors) and for unknown slugs.
async function open(slug) {
  if (!scene || !projects.some((p) => p.slug === slug)) return;
  await scene.insert(slug);
  sound?.play('insert');
  await windows.openPost(slug);
  const path = pathFor(slug);
  if (location.pathname !== path) history.pushState(null, '', path);
}

async function close() {
  windows?.close(); // fires desk:window-closed, which runs afterClose()
  await afterClose(); // also covers a loaded cassette with no open window
}

function hover(slug) {
  st.hover = slug ?? null;
  if (scene) scene.setHover(st.hover);
  panel?.showProject(projects.find((p) => p.slug === st.hover) ?? null);
}

async function boot() {
  login = createLogin({ root: $('login'), onUnlock: () => { sound?.unlock().catch(() => {}); } });
  const support = detectSupport(window);
  if (support.webgl2) root.classList.add('desk-on'); // before any await: the listing never flashes
  try {
    sound = createSound();
    windows = createWindows({ root: $('windows') });
    panel = createPanel({ root: $('panel'), imageUrl: '/assets/desk/panel.jpg' });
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
    scene = await createDeskScene({
      container: $('scene'),
      projects,
      quality: support.quality,
      reducedMotion: support.reducedMotion,
      onProgress: (p) => login.setProgress(p),
    });
    scene.on('hover', (slug) => hover(slug));
    scene.on('select', (slug) => open(slug));
    st.mode = 'scene';
    login.setReady();
  } catch (e) {
    console.warn('desk: scene failed, using fallback', e);
    scene = null;
    toFallback();
  }
}

window.addEventListener('popstate', () => {
  const r = parsePath(location.pathname);
  if (r.view === 'post') open(r.slug); else close();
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
