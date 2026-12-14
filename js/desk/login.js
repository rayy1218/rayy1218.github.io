// Login-style loading screen. The markup and look live in _layouts/scene.html + css/desk.css
// (so it paints without JS); this module only drives clock, progress dots and unlock.
import { formatClock } from './clock.js';

const FLAG = 'desk.loggedIn';
const DOTS = 14;
// While the login is up nothing behind it may take focus or clicks: the scene (with its proxy buttons), the panel and the dock are inert + aria-hidden.
const BEHIND = '#scene, #panel, #dock';

export function shouldShowLogin(storage) {
  try { return (storage ?? globalThis.sessionStorage).getItem(FLAG) !== '1'; } catch { return true; }
}

export function dotsFilled(p, total = DOTS) {
  const n = Number(p);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(1, Math.max(0, n)) * total);
}

export function createLogin({ root, onUnlock = () => {}, storage } = {}) {
  const doc = root.ownerDocument;
  const html = doc?.documentElement;
  const part = (n) => root.querySelector(`[data-login="${n}"]`) ?? doc?.querySelector?.(`[data-login="${n}"]`) ?? null;
  const dots = Array.from(root.querySelectorAll('.login-dot'));
  const prompt = part('prompt');
  const bar = part('bar');
  const status = part('status'); // inside the dialog: the 'Ready' note is announced while it is shown
  const alertEl = part('alert') ?? status; // outside the dialog: a failure note must survive the dialog hiding
  const timeEl = part('time');
  const dateEl = part('date');
  let store = storage;
  if (!store) { try { store = globalThis.sessionStorage; } catch { store = null; } }

  let shown = shouldShowLogin(store ?? undefined);
  let ready = false;
  let timer = null;
  let onKey = null;

  const tick = () => {
    const c = formatClock(new Date());
    if (timeEl) timeEl.textContent = c.time;
    if (dateEl) dateEl.textContent = c.date;
  };

  const reduced = () => {
    try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  };

  // Move the big login clock onto the top-left widget while the overlay fades (skipped for reduced motion).
  // Measured BEFORE the state change, so style recalc keeps the overlay rendered and the fade can transition.
  function flyClock() {
    try {
      const from = timeEl?.getBoundingClientRect?.();
      const to = doc?.querySelector?.('#clock .clock-time')?.getBoundingClientRect?.();
      if (!from || !to || !from.width || !to.width || reduced()) return;
      timeEl.style.transformOrigin = '0 0';
      timeEl.style.transition = 'transform 0.5s ease';
      timeEl.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width})`;
    } catch { /* cosmetic only */ }
  }

  const behind = (on) => {
    for (const n of doc?.querySelectorAll?.(BEHIND) ?? []) {
      n.inert = on;
      if (on) n.setAttribute('aria-hidden', 'true'); else n.removeAttribute('aria-hidden');
    }
  };

  function teardown() {
    shown = false;
    behind(false);
    if (timer) clearInterval(timer);
    if (onKey) doc?.removeEventListener?.('keydown', onKey);
    try { store?.setItem(FLAG, '1'); } catch { /* storage blocked: login just shows again next time */ }
    html?.classList.remove('desk-login');
    root.setAttribute('aria-hidden', 'true');
  }

  function hideNow() { root.classList.add('leaving', 'done'); }

  // Real user gesture only: animate out, then call onUnlock (sound may start).
  function finishByUser() {
    flyClock();
    teardown();
    root.classList.add('leaving');
    let fin = false;
    const done = () => { if (fin) return; fin = true; root.classList.add('done'); };
    root.addEventListener('transitionend', (e) => { if (e.target === root && e.propertyName === 'opacity') done(); });
    const t = setTimeout(done, 900);
    t.unref?.();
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
    // No gesture: hide the login and let the fallback listing show. Never calls onUnlock.
    setFailed() {
      if (!shown) return;
      if (alertEl) alertEl.textContent = 'The 3D desk could not load. Showing the plain list instead.';
      teardown();
      hideNow();
    },
    // Called from a user gesture (click / Enter) or the test hook.
    unlock() {
      if (!shown) return;
      finishByUser();
    },
    get isShown() { return shown; },
  };

  if (shown) {
    html?.classList.add('desk-login');
    behind(true);
    tick();
    timer = setInterval(tick, 1000);
    timer.unref?.();
    const go = () => { if (ready) api.unlock(); };
    prompt?.addEventListener('click', go);
    root.addEventListener('click', go);
    onKey = (e) => {
      if (e.key === 'Enter' && !e.repeat && !e.isComposing && e.target !== prompt) go();
    };
    doc?.addEventListener('keydown', onKey);
  } else {
    hideNow();
    root.setAttribute('aria-hidden', 'true');
  }
  return api;
}
