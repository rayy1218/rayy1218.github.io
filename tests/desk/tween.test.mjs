import test from 'node:test';
import assert from 'node:assert/strict';
import { easeInOutCubic, easeOutCubic, tween, createTimeline } from '../../js/desk/scene/tween.js';

test('easeInOutCubic anchors and monotonic', () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  let prev = -1;
  for (let i = 0; i <= 20; i++) { const v = easeInOutCubic(i / 20); assert.ok(v >= prev); prev = v; }
  assert.equal(easeInOutCubic(-1), 0);
  assert.equal(easeInOutCubic(2), 1);
  assert.equal(easeOutCubic(1), 1);
});

// A manual driver: drive(fn) registers fn(dt) -> keepGoing; returns remove(). step(dt) runs every registered fn.
function manualDriver() {
  const fns = new Set();
  return { drive: (fn) => { fns.add(fn); return () => fns.delete(fn); }, step: (dt) => { for (const f of [...fns]) if (!f(dt)) fns.delete(f); }, size: () => fns.size };
}

test('tween: runs from -> to, ends exactly on `to`, resolves once', async () => {
  const d = manualDriver(), seen = [];
  let done = false;
  const p = tween({ from: 0, to: 10, duration: 1, ease: (t) => t, drive: d.drive, onUpdate: (v) => seen.push(v) }).then(() => { done = true; });
  d.step(0.25); d.step(0.25);
  assert.deepEqual(seen, [2.5, 5]);
  d.step(0.6);
  await p;
  assert.equal(seen.at(-1), 10);
  assert.equal(done, true);
  assert.equal(d.size(), 0);
});

test('tween: zero duration applies the end value immediately', async () => {
  const d = manualDriver(); let last = null;
  await tween({ from: 1, to: 2, duration: 0, drive: d.drive, onUpdate: (v) => { last = v; } });
  assert.equal(last, 2);
});

test('tween: cancel resolves and stops updates', async () => {
  const d = manualDriver(); let n = 0;
  const t = tween({ from: 0, to: 1, duration: 1, drive: d.drive, onUpdate: () => { n++; } });
  d.step(0.1); t.cancel(); await t;
  const before = n; d.step(0.1);
  assert.equal(n, before);
  assert.equal(d.size(), 0);
});

test('createTimeline: segments get local progress, overlap, and total length', () => {
  const calls = [];
  const tl = createTimeline([
    { at: 0, duration: 0.5, ease: (t) => t, update: (p) => calls.push(['a', +p.toFixed(3)]) },
    { at: 0.25, duration: 0.5, ease: (t) => t, update: (p) => calls.push(['b', +p.toFixed(3)]) },
  ]);
  assert.equal(tl.duration, 0.75);
  tl.seek(0.25);
  assert.deepEqual(calls, [['a', 0.5], ['b', 0]]);
  calls.length = 0; tl.seek(0.75);
  assert.deepEqual(calls, [['a', 1], ['b', 1]]);
  calls.length = 0; tl.seek(0.1);   // seeking backwards re-evaluates both (b is clamped to 0)
  assert.deepEqual(calls, [['a', 0.2], ['b', 0]]);
});

test('tween: a driver that keeps calling after the end gets no further updates', async () => {
  let n = 0, fnRef = null;
  const p = tween({ from: 0, to: 1, duration: 0.1, drive: (fn) => { fnRef = fn; return () => {}; }, onUpdate: () => { n++; } });
  fnRef(0.2); await p;
  const after = n; fnRef(0.1); fnRef(0.1);
  assert.equal(n, after);
});
