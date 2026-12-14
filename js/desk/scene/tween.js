// Tiny tween helpers (no three.js import, unit-tested in node).
//
//   easeInOutCubic(t), easeOutCubic(t), easeInCubic(t)   t clamped to 0..1
//   tween({from, to, duration, ease, onUpdate, drive}) -> Promise<void> with .cancel()
//       Animates a number (seconds). `drive(fn)` registers fn(dt) -> keepGoing and returns a remove() function; the scene passes
//       ctx.addUpdate so the render loop wakes up and the shadow maps follow the motion. Without `drive` it runs on requestAnimationFrame
//       (or setTimeout in node). The last onUpdate is always exactly `to`. cancel() resolves the promise without applying the end value.
//   createTimeline(segments) -> {duration, seek(t)}
//       segments = [{at, duration, ease?, update(progress 0..1)}] in seconds. seek(t) evaluates every segment at its clamped local
//       progress (so overlaps work and seeking is idempotent and order independent).
export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const easeInOutCubic = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2; };
export const easeOutCubic = (t) => 1 - (1 - clamp01(t)) ** 3;
export const easeInCubic = (t) => clamp01(t) ** 3;
export const linear = clamp01;

function defaultDrive(fn) {
  let stopped = false, last = 0, handle = 0;
  const raf = typeof requestAnimationFrame === 'function';
  const tick = () => {
    if (stopped) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (fn(dt)) handle = raf ? requestAnimationFrame(tick) : setTimeout(tick, 8);
  };
  last = typeof performance !== 'undefined' ? performance.now() : Date.now();
  handle = raf ? requestAnimationFrame(tick) : setTimeout(tick, 8);
  return () => { stopped = true; if (raf) cancelAnimationFrame(handle); else clearTimeout(handle); };
}

export function tween({ from = 0, to = 1, duration = 1, ease = easeInOutCubic, onUpdate = () => {}, drive = defaultDrive } = {}) {
  let remove = () => {}, finish, cancelled = false, done = false, elapsed = 0;
  const p = new Promise((resolve) => { finish = resolve; });
  if (!(duration > 0)) { onUpdate(to); finish(); p.cancel = () => {}; return p; }
  remove = drive((dt) => {
    if (cancelled || done) return false;
    elapsed += dt;
    const k = Math.min(1, elapsed / duration);
    onUpdate(k >= 1 ? to : from + (to - from) * ease(k));
    if (k >= 1) { done = true; finish(); return false; }
    return true;
  });
  p.cancel = () => { if (cancelled) return; cancelled = true; remove(); finish(); };
  return p;
}

export function createTimeline(segments) {
  const duration = segments.reduce((m, s) => Math.max(m, s.at + s.duration), 0);
  return {
    duration,
    seek(t) {
      for (const s of segments) {
        const k = s.duration > 0 ? clamp01((t - s.at) / s.duration) : t >= s.at ? 1 : 0;
        s.update((s.ease ?? linear)(k));
      }
    },
  };
}
