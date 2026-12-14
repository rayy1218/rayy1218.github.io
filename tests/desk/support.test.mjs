import test from 'node:test';
import assert from 'node:assert/strict';
import { detectSupport } from '../../js/desk/support.js';

function fakeWin({ webgl2 = true, reduced = false, coarse = false, search = '', width = 1280 } = {}) {
  const w = {
    location: { search },
    innerWidth: width,
    matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? reduced : q.includes('pointer: coarse') ? coarse : false }),
  };
  if (webgl2) w.WebGL2RenderingContext = function () {};
  return w;
}

test('full support, high quality', () => {
  assert.deepEqual(detectSupport(fakeWin()), { webgl2: true, reducedMotion: false, coarse: false, quality: 'high' });
});
test('no WebGL2RenderingContext', () => {
  assert.equal(detectSupport(fakeWin({ webgl2: false })).webgl2, false);
});
test('reduced motion', () => {
  assert.equal(detectSupport(fakeWin({ reduced: true })).reducedMotion, true);
});
test('coarse pointer is low quality', () => {
  const s = detectSupport(fakeWin({ coarse: true }));
  assert.equal(s.coarse, true);
  assert.equal(s.quality, 'low');
});
test('narrow width is low quality', () => {
  assert.equal(detectSupport(fakeWin({ width: 500 })).quality, 'low');
});
test('?nowebgl=1 forces webgl2 false', () => {
  assert.equal(detectSupport(fakeWin({ search: '?nowebgl=1' })).webgl2, false);
});
