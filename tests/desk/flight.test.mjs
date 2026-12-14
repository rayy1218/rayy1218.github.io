import test from 'node:test';
import assert from 'node:assert/strict';
import { FLIGHT, cassettePose, doorFactor, dollyFactor } from '../../js/desk/scene/flight.js';

const stage = [-0.112, 0.0505 + 0.0085 - 0.0085, 0.115], slot = [-0.112, 0.0455, 0.062];
const starts = [[-0.19, 0.29, -0.14], [-0.31, 0.29, -0.14], [0.05, 0.29, -0.138], [-0.1, 0.39, -0.1]]; // shelf slots in deck-local metres, incl. a back-rank one

test('pose: exact at the ends of each phase', () => {
  for (const s of starts) {
    assert.deepEqual(cassettePose(0, s, stage, slot).pos, s);
    assert.deepEqual(cassettePose(FLIGHT.arc[1], s, stage, slot).pos.map((n) => +n.toFixed(9)), stage);
    assert.deepEqual(cassettePose(FLIGHT.total, s, stage, slot).pos, slot);
  }
});

test('pose: continuous (no step larger than 25 mm per 5 ms, i.e. under 5 m/s)', () => {
  for (const s of starts) {
    let prev = cassettePose(0, s, stage, slot).pos;
    for (let t = 0.005; t <= 1.0001; t += 0.005) {
      const p = cassettePose(t, s, stage, slot).pos;
      assert.ok(Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) < 0.025, `jump at t=${t}`);
      prev = p;
    }
  }
});

test('pose: before sliding in, the cassette never touches the deck body (plate front at z 0.085) or the open tray', () => {
  const half = [0.05 + 0.01, 0.0315 + 0.01, 0.006 + 0.004]; // + margin for tilt
  for (const s of starts) {
    for (let t = 0; t <= FLIGHT.arc[1]; t += 0.004) {
      const [x, y, z] = cassettePose(t, s, stage, slot).pos;
      const hitsBody = Math.abs(x) < 0.215 + half[0] && y - half[1] < 0.085 && z - half[2] < 0.085 && z + half[2] > -0.085;
      assert.ok(!hitsBody || t < 0.02, `cassette overlaps the deck at t=${t} (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)})`);
    }
  }
});

test('door and dolly factors', () => {
  assert.equal(doorFactor(0), 0);
  assert.ok(doorFactor(0.3) > 0.999 && doorFactor(0.7) > 0.999);   // fully open while the cassette slides
  assert.equal(doorFactor(1), 0);
  assert.equal(dollyFactor(0), 0); assert.equal(dollyFactor(1), 1);
});
