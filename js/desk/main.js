// Desk orchestrator: boots support detection, data, panel and scene, and exposes window.__desk.
import { detectSupport } from './support.js';
import { loadProjects } from './projects.js';
import { parsePath, pathFor } from './router.js';
import { startClock } from './clock.js';
import { createPanel } from './panel.js';
import { createDeskScene } from './scene/index.js';
import { createWindows } from './windows.js';
import { createSound } from './sound.js';

const root = document.documentElement;
const $ = (id) => document.getElementById(id);

const st = { login: 'hidden', mode: 'fallback', hover: null, loaded: null };
let scene = null;
let projects = [];
let panel = null;
let windows = null;
let sound = null;

function windowName() {
  const c = windows?.current;
  return c ? (c.slug ?? c.kind) : null;
}

async function open(slug) {
  if (!scene) return;
  await scene.insert(slug);
  st.loaded = scene.loaded;
  await windows.openPost(slug);
  sound?.play('insert');
}

async function close() {
  windows?.close();
  if (scene) await scene.eject();
  st.loaded = scene ? scene.loaded : null;
}

function hover(slug) {
  st.hover = slug ?? null;
  if (scene) scene.setHover(st.hover);
  panel?.showProject(projects.find((p) => p.slug === st.hover) ?? null);
}

async function boot() {
  const support = detectSupport(window);
  sound = createSound();
  windows = createWindows({ root: $('windows') });
  panel = createPanel({ root: $('panel'), imageUrl: '/assets/desk/panel.jpg' });
  const clockEl = $('clock');
  if (clockEl) startClock(clockEl);

  try {
    projects = await loadProjects();
  } catch (e) {
    console.warn('desk: projects unavailable', e);
  }

  if (!support.webgl2) return;
  root.classList.add('desk-on');
  try {
    scene = await createDeskScene({
      container: $('scene'),
      projects,
      quality: support.quality,
      reducedMotion: support.reducedMotion,
      onProgress: () => {},
    });
    scene.on('hover', (slug) => hover(slug));
    scene.on('select', (slug) => open(slug));
    st.mode = 'scene';
  } catch (e) {
    console.warn('desk: scene failed, using fallback', e);
    scene = null;
    root.classList.remove('desk-on');
    st.mode = 'fallback';
  }
}

window.addEventListener('popstate', () => {
  const r = parsePath(location.pathname);
  if (r.view === 'post') open(r.slug); else close();
});
$('windows')?.addEventListener('desk:window-closed', () => {
  if (scene && scene.loaded) close();
});

window.__desk = {
  ready: boot().catch((e) => { console.warn('desk: boot failed', e); root.classList.remove('desk-on'); st.mode = 'fallback'; }),
  state: () => ({ login: st.login, mode: st.mode, hover: st.hover, loaded: scene ? scene.loaded : null, window: windowName() }),
  async unlock() { await sound?.unlock(); },
  hover,
  open,
  close,
};
