import test from 'node:test';
import assert from 'node:assert/strict';
import { toGlyphGrid } from '../../js/desk/ascii.js';
import { glyphLuminance } from '../../js/desk/panel.js';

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

const px = (vals) => Uint8ClampedArray.from(vals.flatMap((v) => [v, v, v, 255]));
test('glyphLuminance: only the brightest cells get glyphs, brightest maps to 1', () => {
  const l = glyphLuminance(px([0, 10, 20, 30, 40, 50, 60, 70, 80, 255]), 10, 1, 0.2);
  assert.equal(l[0], 0); assert.equal(l[5], 0);
  assert.equal(l[9], 1);
  assert.ok(l[8] === 0 || l[8] > 0);
  assert.ok(l.filter((v) => v > 0).length <= 3);
});
test('glyphLuminance: flat input does not divide by zero', () => {
  const l = glyphLuminance(px([100, 100, 100, 100]), 2, 2);
  assert.ok([...l].every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
});

test('nextGlyph: stays within one step of its level and never blanks', async () => {
  const { nextGlyph } = await import('../../js/desk/ascii.js');
  assert.equal(nextGlyph(5, 9, 0), 4);
  assert.equal(nextGlyph(5, 9, 0.5), 5);
  assert.equal(nextGlyph(5, 9, 0.99), 6);
  assert.equal(nextGlyph(1, 9, 0), 1);
  assert.equal(nextGlyph(9, 9, 0.99), 9);
});
