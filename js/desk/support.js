// Capability detection. Cheap and synchronous; a real scene failure is handled in main.js.

export function detectSupport(win = window) {
  const mq = (q) => {
    try { return !!(win.matchMedia && win.matchMedia(q).matches); } catch { return false; }
  };
  const forced = /(?:^|[?&])nowebgl=1(?:&|$)/.test(win.location?.search ?? '');
  const webgl2 = !forced && typeof win.WebGL2RenderingContext !== 'undefined';
  const reducedMotion = mq('(prefers-reduced-motion: reduce)');
  const coarse = mq('(pointer: coarse)');
  const narrow = typeof win.innerWidth === 'number' && win.innerWidth < 768;
  return { webgl2, reducedMotion, coarse, quality: coarse || narrow ? 'low' : 'high' };
}
