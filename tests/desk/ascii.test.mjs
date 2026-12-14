import test from 'node:test';
import assert from 'node:assert/strict';
import { toGlyphGrid } from '../../js/desk/ascii.js';

test('all zero gives rows of spaces', () => {
  assert.deepEqual(toGlyphGrid(new Float32Array(6), 3, 2), ['   ', '   ']);
});
test('all one gives rows of @', () => {
  assert.deepEqual(toGlyphGrid(new Float32Array(6).fill(1), 3, 2), ['@@@', '@@@']);
});
test('2x1 [0,1] gives " @"', () => {
  assert.deepEqual(toGlyphGrid(Float32Array.from([0, 1]), 2, 1), [' @']);
});
test('mid luminance maps into the ramp and out-of-range values clamp', () => {
  const g = toGlyphGrid(Float32Array.from([-3, 0.5, 9]), 3, 1);
  assert.equal(g[0][0], ' ');
  assert.equal(g[0][2], '@');
  assert.ok(' .:-=+*#%@'.includes(g[0][1]) && g[0][1] !== ' ' && g[0][1] !== '@');
});
test('custom ramp', () => {
  assert.deepEqual(toGlyphGrid(Float32Array.from([0, 1]), 2, 1, 'ab'), ['ab']);
});
