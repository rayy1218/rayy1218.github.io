// Login-style loading screen. The markup and look live in _layouts/scene.html + css/desk.css
// (so it paints without JS); this module only drives clock, progress dots and unlock.
import { formatClock } from './clock.js';

const FLAG = 'desk.loggedIn';
const DOTS = 14;

export function shouldShowLogin(storage = globalThis.sessionStorage) {
  try { return storage.getItem(FLAG) !== '1'; } catch { return true; }
}

export function dotsFilled(p, total = DOTS) {
  const n = Number(p);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(1, Math.max(0, n)) * total);
}

export function createLogin({ root, onUnlock = () => {}, storage } = {}) {
  const doc = root.ownerDocument;
  const html = doc?.documentElement;
  const part = (n) => root.querySelector(`[data-login="${n}"]`);
  const dots = Array.from(root.querySelectorAll('.login-dot'));
  const prompt = part('prompt');
  const bar = part('bar');
  const status = part('status');
  const timeEl = part('time');
  const dateEl = part('date');
  let store = storage;
  if (!store) { try { store = globalThis.sessionStorage; } catch { store = null; } }

  let shown = shouldShowLogin(store ?? undefined);
  let ready = false;
  let timer = null;

  const tick = () => {
    const c = formatClock(new Date());
    if (timeEl) timeEl.textContent = c.time;
    if (dateEl) dateEl.textContent = c.date;
  };

  function finish() {
    shown = false;
    if (timer) clearInterval(timer);
    try { store?.setItem(FLAG, '1'); } catch { /* private mode: login just shows again */ }
    html?.classList.remove('desk-login');
    root.classList.add('leaving');
    root.setAttribute('aria-hidden', 'true');
    onUnlock();
  }

  const api = {
    setProgress(p) {
      if (!shown) return;
      const n = dotsFilled(p, dots.length || DOTS);
      dots.forEach((d, i) => d.classList.toggle('on', i < n));
      bar?.setAttribute('aria-valuenow', String(Math.round(Math.min(1, Math.max(0, Number(p) || 0)) * 100)));
    },
    setReady() {
      if (!shown) return;
      ready = true;
      api.setProgress(1);
      root.classList.add('ready');
      if (prompt) { prompt.hidden = false; prompt.focus?.(); }
      if (status) status.textContent = 'Ready. Press Enter or click to log in.';
    },
    setFailed() {
      if (!shown) return;
      if (status) status.textContent = 'The 3D desk could not load. Showing the plain list instead.';
      finish();
    },
    unlock() {
      if (!shown) return;
      finish();
    },
    get isShown() { return shown; },
  };

  if (shown) {
    html?.classList.add('desk-login');
    tick();
    timer = setInterval(tick, 1000);
    timer.unref?.();
    const go = () => { if (ready) api.unlock(); };
    prompt?.addEventListener('click', go);
    root.addEventListener('click', go);
    doc?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target !== prompt) go();
    });
  } else {
    root.classList.add('leaving');
    root.setAttribute('aria-hidden', 'true');
  }
  return api;
}
