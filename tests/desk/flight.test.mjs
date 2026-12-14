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
const { Vector3, Quaternion, Matrix4 } = await import('three');
const { FLIGHT, withSidestep, liftFor, flightPose, doorFactor, dollyFactor, startFromShelf, holderPose, SHELF_TO_DECK } = await import('../../js/desk/scene/flight.js');
const { shelfSlots, slotTransform } = await import('../../js/desk/scene/shelf.js');
const { DECK } = await import('../../js/desk/scene/deck.js');
const { LAYOUT } = await import('../../js/desk/scene/room.js');
const { CASSETTE } = await import('../../js/desk/scene/cassette.js');

// The shelf layout itself leaves some neighbours touching or up to ~5 mm interpenetrated at rest (dense rows overlap 4 mm in plan; the two-rank
// layout leans the back rank into the front rank). The path may add at most NB_TOL on top of the resting penetration (measured peak: 2 mm).
const NB_TOL = 0.0025, NB_TOL_BLOCKED = 0.0055;
const E = [CASSETTE.w / 2, CASSETTE.h / 2, CASSETTE.d / 2];
const rawStart = (slots, i) => { const tr = slotTransform(slots[i]); return startFromShelf(tr.position, tr.quaternion); };
const startFor = (slots, i) => withSidestep(rawStart(slots, i), slots.map((_, j) => rawStart(slots, j)).filter((_, j) => j !== i));
// lattice of points inside a cassette box (shrunk by `shrink` per side)
function lattice(p, q, shrink = 0) {
  const pts = [], m = new Matrix4().compose(p, q, new Vector3(1, 1, 1));
  for (const x of [-1, -0.5, 0, 0.5, 1]) for (const y of [-1, -0.5, 0, 0.5, 1]) for (const z of [-1, 0, 1]) {
    pts.push(new Vector3(x * (E[0] - shrink), y * (E[1] - shrink), z * (E[2] - shrink)).applyMatrix4(m));
  }
  return pts;
}
// Deepest point of box B's lattice inside box A (metres, > 0 = penetration; <= 0 = clear).
const pen = (ap, aq, bp, bq) => {
  let best = -1;
  const inv = aq.clone().invert();
  for (const pt of lattice(bp, bq)) {
    const l = pt.sub(ap).applyQuaternion(inv);
    best = Math.max(best, Math.min(E[0] - Math.abs(l.x), E[1] - Math.abs(l.y), E[2] - Math.abs(l.z)));
  }
  return best;
};

test('pose: exact at t=0, and at t=1 it is the loaded slot pose', () => {
  const slots = shelfSlots(5);
  for (let i = 0; i < 5; i++) {
    const s = startFor(slots, i);
    const p0 = flightPose(0, s);
    assert.ok(p0.position.distanceTo(s.p) < 1e-12 && p0.quaternion.angleTo(s.q) < 1e-6);
    const p1 = flightPose(FLIGHT.total, s);
    assert.ok(p1.position.distanceTo(new Vector3(DECK.slot.x, DECK.slot.y, DECK.slot.z)) < 1e-9, 'loaded = slot');
    assert.ok(p1.quaternion.angleTo(new Quaternion()) < 1e-6);
    assert.ok(p1.door < 1e-9);
  }
});

test('pose: continuous, nothing faster than 6 m/s', () => {
  for (const n of [5, 12]) {
    const slots = shelfSlots(n);
    for (let i = 0; i < n; i++) {
      const s = startFor(slots, i);
      let prev = flightPose(0, s).position.clone();
      for (let t = 0.005; t <= 1.0001; t += 0.005) {
        const p = flightPose(t, s).position;
        assert.ok(p.distanceTo(prev) < 0.03, `n=${n} i=${i} jump at t=${t}`);
        prev = p.clone();
      }
    }
  }
});

test('flight: for every shelf size 1..12 and every cassette, the oriented box never hits a neighbour (beyond its resting overlap), the window frame bar (which hangs below the sill), the wall or the deck', () => {
  const barBottom = LAYOUT.window.y0 - 0.04 - LAYOUT.desk.y;       // deck-local
  const d = DECK.door, hole = { x0: d.x - d.w / 2, x1: d.x + d.w / 2, y0: d.y0, y1: d.y0 + d.h };
  for (let n = 1; n <= 12; n++) {
    const slots = shelfSlots(n);
    const restPen = slots.map((_, i) => slots.map((__, j) => { const a = startFor(slots, i), b = startFor(slots, j); return i === j ? 0 : Math.max(pen(a.p, a.q, b.p, b.q), pen(b.p, b.q, a.p, a.q)); }));
    for (let i = 0; i < n; i++) {
      const s = startFor(slots, i);
      // Back-rank cassettes with a forward-staggered neighbour on BOTH sides (gap 92 mm < 100 mm wide) cannot get out without grazing them (no headroom to go over,
      // no room to step aside): they graze the neighbours by the plan overlap (measured up to 5 mm at the side edge, ~5 px for ~60 ms).
      const tol = liftFor(s) < FLIGHT.tightBelow && s.side === 0 ? NB_TOL_BLOCKED : NB_TOL;
      for (let t = 0; t <= 1.00001; t += 0.004) {
        const { position: p, quaternion: q, door } = flightPose(t, s);
        const pts = lattice(p, q);
        for (const pt of pts) {
          const fail = (what) => assert.fail(`n=${n} cassette ${i} t=${t.toFixed(3)}: ${what} at (${pt.x.toFixed(3)}, ${pt.y.toFixed(3)}, ${pt.z.toFixed(3)})`);
          // window frame bar (world z -0.04..0.02) and sill (world z -0.02..0.08)
          const zw = pt.z + LAYOUT.deck.z;                                // world z
          if (zw < 0.02 && pt.y > barBottom - 0.002) fail('hits the window frame bar');
          if (zw < -0.0005) fail('goes through the wall');
          if (t > 0.01 && pt.y + LAYOUT.desk.y < LAYOUT.shelf.y - 0.0005 && zw < 0.12 && pt.x > LAYOUT.shelf.x0 - LAYOUT.deck.x - 0.002 && pt.x < LAYOUT.shelf.x1 - LAYOUT.deck.x + 0.002 && t < 0.3) fail('dips below the shelf top');
          // deck body: solid except the opening (x/y of the hole) in front of the well
          const inBody = Math.abs(pt.x) < DECK.size.w / 2 && pt.y > 0.006 && pt.y < DECK.size.h && pt.z < DECK.plate.front && pt.z > -DECK.size.d / 2;
          const inHole = pt.x > hole.x0 + 0.0005 && pt.x < hole.x1 - 0.0005 && pt.y > hole.y0 && pt.y < hole.y1 && pt.z > 0.036;
          if (inBody && !inHole) fail('goes into the deck body');
        }
        // neighbours (resting at home): penetration may not grow beyond what the resting layout already has, plus NB_TOL
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const hs = startFor(slots, j);
          const d = Math.max(pen(p, q, hs.p, hs.q), pen(hs.p, hs.q, p, q));
          assert.ok(d <= Math.max(0, restPen[i][j]) + tol, `n=${n} cassette ${i} t=${t.toFixed(3)}: penetrates neighbour ${j} by ${(d * 1000).toFixed(1)} mm (at rest ${(restPen[i][j] * 1000).toFixed(1)} mm)`);
        }
        // door: the cassette stays behind the door's inner face (door-local z < 0) while it is near the door
        const dm = new Matrix4().makeRotationX(door).setPosition(d.x, d.y0, d.z).invert();
        for (const pt of lattice(p, q)) {
          const l = pt.clone().applyMatrix4(dm);
          if (Math.abs(l.x) < d.w / 2 && l.y > 0 && l.y < d.h && l.z > -0.012 - 0.03 && t > FLIGHT.arc[0] + 0.2) {
            assert.ok(l.z < -0.0025, `n=${n} cassette ${i} t=${t.toFixed(3)}: crosses the door plane (local z ${l.z.toFixed(4)})`);
          }
        }
      }
    }
  }
});

test('holder pose: bottom edge of the cassette sits on the ledge, rides with the door, ends at the slot', () => {
  const a = holderPose(0);
  assert.ok(a.position.distanceTo(new Vector3(DECK.slot.x, DECK.slot.y, DECK.slot.z)) < 1e-12);
  const open = holderPose(DECK.door.open);
  assert.ok(open.quaternion.angleTo(new Quaternion()) > 0.45, 'cassette tilts with the door');
  assert.ok(DECK.door.open > 0.4 && DECK.door.open < 0.6, 'door tilts about 25-35 degrees');
});

test('door and dolly factors', () => {
  assert.equal(doorFactor(0), 0);
  assert.ok(doorFactor(0.3) > 0.999 && doorFactor(0.7) > 0.999);
  assert.equal(doorFactor(1), 0);
  assert.equal(dollyFactor(0), 0); assert.equal(dollyFactor(1), 1);
});
