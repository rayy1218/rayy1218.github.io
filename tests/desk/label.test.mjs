import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const vendor = pathToFileURL(path.resolve('vendor/three') + '/').href;
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, next) {
  if (s === 'three') return { url: ${JSON.stringify(vendor)} + 'three.module.js', shortCircuit: true };
  if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(vendor)} + 'addons/' + s.slice(13), shortCircuit: true };
  return next(s, c);
}`));

const { fitLabelLines, fitLabelText, LABEL_MAX_PX, LABEL_MIN_PX } = await import('../../js/desk/scene/label.js');
const { shelfSlots, SHELF } = await import('../../js/desk/scene/shelf.js');
const { shellTint, TINTS, hashSlug, tapeProgress } = await import('../../js/desk/scene/cassette.js');

// measure(s) is the width of s at the 28 px reference size; fitLabelText scales it linearly.
const mono = (s) => s.length * 14;

test('fitLabelText: a short title keeps 28 px', () => {
  assert.deepEqual(fitLabelText('Wallet', 190, mono), { text: 'Wallet', sizePx: 28 });
  assert.equal(LABEL_MAX_PX, 28);
  assert.equal(LABEL_MIN_PX, 16);
});

test('fitLabelText: a long title shrinks, never below 16 px', () => {
  const r = fitLabelText('Mushroom Farm Climate', 190, mono); // 21 chars = 294 px at 28
  assert.ok(r.sizePx < 28 && r.sizePx >= 16, `size ${r.sizePx}`);
  assert.equal(r.text, 'Mushroom Farm Climate');
  assert.ok(mono(r.text) * r.sizePx / 28 <= 190);
  assert.equal(fitLabelText('Mushroom Farm Climate', 190, mono).sizePx, Math.floor(190 / 294 * 28) >= 16 ? Math.floor(190 / 294 * 28) : 16);
});

test('fitLabelText: too long even at 16 px truncates with an ellipsis', () => {
  const r = fitLabelText('Format-Preserving Code Generator For Everything', 190, mono);
  assert.equal(r.sizePx, 16);
  assert.ok(r.text.endsWith('…'));
  assert.ok(mono(r.text) * 16 / 28 <= 190);
  // one more character would no longer fit
  const base = r.text.slice(0, -1);
  assert.ok(mono(base + 'x…') * 16 / 28 > 190);
});

test('fitLabelText: degenerate inputs do not throw', () => {
  assert.deepEqual(fitLabelText('', 100, mono), { text: '', sizePx: 28 });
  assert.equal(fitLabelText('abc', 0, mono).text, '…');
});

test('shelfSlots: five cassettes, 0.02 m gaps, centred on the 0.58 m run', () => {
  const s = shelfSlots(5);
  assert.equal(s.length, 5);
  assert.ok(s.every((p) => p.row === 0));
  for (let i = 1; i < 5; i++) assert.ok(Math.abs(s[i].x - s[i - 1].x - 0.12) < 1e-9, 'pitch 0.12 = 0.100 + 0.02 gap');
  assert.ok(Math.abs(s[0].x + s[4].x) < 1e-9);
  assert.ok(s[0].x - 0.05 >= -0.29 - 1e-9 && s[4].x + 0.05 <= 0.29 + 1e-9);
  assert.ok(s[0].x < s[4].x, 'index 0 (newest) is leftmost');
});

test('shelfSlots: leaning on the wall, standing on the board', () => {
  for (const p of shelfSlots(5)) {
    // top-back corner touches the wall (local z -0.06) to within a millimetre, nothing pokes through
    const topBackZ = p.z - (0.063 / 2) * Math.sin(p.tilt) - (0.012 / 2) * Math.cos(p.tilt);
    assert.ok(topBackZ >= -0.06 - 1e-6 && topBackZ < -0.06 + 0.001, `topBackZ ${topBackZ}`);
    const bottomY = p.y - (0.063 / 2) * Math.cos(p.tilt) - (0.012 / 2) * Math.sin(p.tilt);
    assert.ok(Math.abs(bottomY) < 1e-6, `bottom at board top, got ${bottomY}`);
    assert.ok(Math.abs(p.rotY) < 0.06);
  }
});

test('shelfSlots: 12 cassettes = two rows of 6 on boards rowPitch apart, all inside the run', () => {
  const s = shelfSlots(12);
  assert.equal(s.length, 12);
  assert.equal(s.filter((p) => p.row === 0).length, 6);
  assert.equal(s.filter((p) => p.row === 1).length, 6);
  const bottom = (p) => p.y - (0.063 / 2) * Math.cos(p.tilt) - (0.012 / 2) * Math.sin(p.tilt);
  for (const p of s) assert.ok(Math.abs(bottom(p) - p.row * SHELF.rowPitch) < 1e-9, 'row r stands on the board r * rowPitch up');
  for (const p of s) assert.ok(p.x - 0.05 >= -0.29 - 1e-6 && p.x + 0.05 <= 0.29 + 1e-6, `x ${p.x}`);
  // no two neighbours collide in plan: same row + same z need >= 0.1 m, otherwise they are staggered in depth
  for (let i = 1; i < 6; i++) {
    const a = s[i - 1], b = s[i];
    assert.ok(Math.abs(b.x - a.x) >= 0.1 - 1e-9 || Math.abs(b.z - a.z) >= 0.012 - 1e-9, `slot ${i} overlaps its neighbour`);
  }
});

test('shelfSlots: 1..12 all valid, growth keeps the order, 0 is empty', () => {
  assert.deepEqual(shelfSlots(0), []);
  for (let n = 1; n <= 12; n++) assert.equal(shelfSlots(n).length, n);
  assert.deepEqual(shelfSlots(7).map((p) => p.row), [0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(shelfSlots(5), shelfSlots(5), 'pure and deterministic');
});

test('shellTint: deterministic from slug, always a palette entry, palette is varied', () => {
  assert.equal(shellTint('wallet'), shellTint('wallet'));
  assert.ok(TINTS.length >= 6);
  for (const slug of ['wallet', 'workspace', 'mushroom-farm', 'round-robin-job-scheduler', 'format-preserving-code-generator', '']) {
    assert.ok(TINTS.includes(shellTint(slug)));
  }
  const used = new Set(['wallet', 'workspace', 'mushroom-farm', 'round-robin-job-scheduler', 'format-preserving-code-generator'].map((s) => shellTint(s).name));
  assert.ok(used.size >= 4, `the five current posts should look different, got ${[...used]}`);
  assert.ok(hashSlug('a') !== hashSlug('b'));
});

test('tapeProgress: 0.2..0.8, deterministic', () => {
  for (const s of ['a', 'wallet', 'zzz']) { const p = tapeProgress(s); assert.ok(p >= 0.2 && p <= 0.8); assert.equal(p, tapeProgress(s)); }
});

test('fitLabelLines: fits on one line when it can, else two balanced lines, else truncates', () => {
  assert.deepEqual(fitLabelLines('Wallet', 190, mono), { lines: ['Wallet'], sizePx: 28 });
  const two = fitLabelLines('Round-Robin Job Scheduler', 130, mono); // 25 chars: too long for one line even at 16 px (~ 9 chars... 200 px)
  assert.equal(two.lines.length, 2);
  assert.equal(two.lines.join(' '), 'Round-Robin Job Scheduler');
  assert.ok(two.sizePx <= 22 && two.sizePx >= 16);
  for (const l of two.lines) assert.ok(mono(l) * two.sizePx / 28 <= 130);
  const cut = fitLabelLines('Supercalifragilisticexpialidocious', 100, mono); // no space to split on
  assert.equal(cut.lines.length, 1); assert.ok(cut.lines[0].endsWith('…')); assert.equal(cut.sizePx, 16);
});
