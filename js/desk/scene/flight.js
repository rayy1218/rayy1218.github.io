// Path + timing for the insert animation (unit-tested in node with the real shelf layout). Deck-local metres, see deck.js.
//
// A real front-loader: the door (hinged at the bottom of the opening) tilts OUTWARD ~29 degrees, the cassette is lowered bottom edge (tape opening)
// first into the holder on the door, and the closing door carries it into the well. Eject plays the same timeline backwards.
//   open   0.00-0.28  door tilts out                               close    0.74-1.00  door shuts, carrying the cassette in
//   lift   0.00-0.17  straight UP out of the slot (no forward move) arc      0.17-0.60  swing to just above the holder, approaching along the door plane
//   descend 0.60-0.74 lowered into the holder, bottom edge first    dolly    0.00-0.70  camera dolly 0 -> 1
// Back-rank cassettes (n > 6, almost no headroom under the window frame) use a different path: they never rise toward the sill. They lift a few mm,
// step aside if a staggered neighbour overlaps them, slide OUT over the front rank, come back down in front of the shelf and then arc (see FLIGHT.tight).
// The lift height is planned per cassette from its real slot: it rises to the window-frame headroom (at most 0.075 m), which clears the neighbours'
// tops in the dense rows and the front rank for the back rank, and never reaches the sill.
import { Vector3, Quaternion, Matrix4, Euler } from 'three';
import { easeInOutCubic, easeOutCubic, clamp01 } from './tween.js';
import { DECK } from './deck.js';
import { LAYOUT } from './room.js';
import { CASSETTE } from './cassette.js';

export const FLIGHT = {
  total: 1.0,
  open: [0, 0.28], close: [0.74, 1.0],
  lift: [0, 0.17], arc: [0.17, 0.6], descend: [0.6, 0.74],
  dolly: [0, 0.7],
  maxLift: 0.075,
  forward: 0.1,       // first Bezier handle: straight out towards the camera after the lift
  hoverBy: 0.055,     // hover pose = holder pose raised along the door plane
  approachBy: 0.07,   // second Bezier handle: arrive travelling down the door plane
  tilt: 0.3,          // rad of extra pitch at the middle of the arc
  headMargin: 0.006,  // kept clear of the window frame bar
  // Back-rank cassettes (n > 6) have almost no headroom under the window frame: they must not rise toward the sill. Instead they lift a few mm to clear
  // the front rank's top, slide OUT over the front rank, come back down in front of the shelf and only then arc over to the deck.
  tightBelow: 0.05,   // lift headroom (m) under which the "slide out first" path is used
  tight: { lift: [0, 0.08], out: [0.08, 0.2], down: [0.2, 0.28], arc: [0.28, 0.6] },
  outBy: 0.075,       // how far forward the slide-out goes (the front rank's front face is ~0.045-0.06 m ahead of the back rank)
};

// shelf anchor -> deck anchor offset (both attach to the room root)
export const SHELF_TO_DECK = new Vector3(
  (LAYOUT.shelf.x0 + LAYOUT.shelf.x1) / 2 - LAYOUT.deck.x,
  LAYOUT.shelf.y - LAYOUT.desk.y,
  LAYOUT.shelf.depth / 2 - LAYOUT.deck.z,
);
// Window frame bar bottom edge in deck-local y (the sill sits above it, so the bar is the binding limit)
export const HEAD_LIMIT_Y = LAYOUT.window.y0 - 0.04 - LAYOUT.desk.y;

const seg = ([a, b], t) => clamp01((t - a) / (b - a));
const pivot = new Vector3(DECK.door.x, DECK.door.y0, DECK.door.z);
const holderLocal = new Vector3(0, DECK.holder.y, DECK.holder.z);
const AX = new Vector3(1, 0, 0);

export const doorFactor = (t) => easeInOutCubic(seg(FLIGHT.open, t)) - easeInOutCubic(seg(FLIGHT.close, t));
export const dollyFactor = (t) => easeInOutCubic(seg(FLIGHT.dolly, t));

// Cassette centre + orientation riding in the holder of a door tilted by `a` rad.
export function holderPose(a, outPos = new Vector3(), outQuat = new Quaternion()) {
  outQuat.setFromAxisAngle(AX, a);
  outPos.copy(holderLocal).applyQuaternion(outQuat).add(pivot);
  return { position: outPos, quaternion: outQuat };
}

// Vertical half-extent of the cassette box in orientation q.
function halfY(q) {
  const m = new Matrix4().makeRotationFromQuaternion(q).elements;
  return Math.abs(m[1]) * CASSETTE.w / 2 + Math.abs(m[5]) * CASSETTE.h / 2 + Math.abs(m[9]) * CASSETTE.d / 2;
}
// How far this cassette may be lifted straight up.
export function liftFor(start) {
  const room = HEAD_LIMIT_Y - FLIGHT.headMargin - (start.p.y + halfY(start.q));
  return Math.max(0, Math.min(FLIGHT.maxLift, room));
}

const eu = new Euler(0, 0, 0, 'YXZ'), qUp = new Quaternion();
// The cassette's orientation with its lean removed (yaw kept).
function upright(q) { eu.setFromQuaternion(q, 'YXZ'); eu.x = 0; eu.z = 0; return qUp.setFromEuler(eu); }

const tmp = { p0: new Vector3(), p1: new Vector3(), p2: new Vector3(), p3: new Vector3(), hp: new Vector3(), hq: new Quaternion(), up: new Vector3(), bump: new Quaternion(), s: new Quaternion() };

// Pose of the cassette at time t. start = {p: Vector3, q: Quaternion} (deck-local slot pose). Returns {position, quaternion, door (rad), dolly (0..1)}.
export function flightPose(t, start, out = { position: new Vector3(), quaternion: new Quaternion() }) {
  const a = doorFactor(t) * DECK.door.open;
  const L = liftFor(start);
  const tight = L < FLIGHT.tightBelow;
  const P = tight ? FLIGHT.tight : { lift: FLIGHT.lift, arc: FLIGHT.arc };
  const { p0, p1, p2, p3, hp, hq, up, bump, s } = tmp;
  if (t >= FLIGHT.descend[1]) {
    holderPose(a, out.position, out.quaternion);
  } else {
    holderPose(DECK.door.open, hp, hq);
    up.set(0, Math.cos(DECK.door.open), Math.sin(DECK.door.open));   // door plane, upwards
    const upQ = upright(start.q).clone();
    if (t <= P.lift[1]) {
      // rise while the cassette straightens up from its lean: lifting a leaning cassette straight up would drive its face into the forward-staggered
      // neighbour in the dense rows (both lean back, so the gap closes by L * tan(lean)); upright it simply slides past.
      const k = easeOutCubic(seg(P.lift, t));
      out.position.copy(start.p); out.position.y += L * k;
      if (tight) out.position.x += (start.side || 0) * k;   // the sidestep happens while lifting, before the slide-out
      out.quaternion.copy(start.q).slerp(upQ, k);
    } else if (tight && t <= FLIGHT.tight.down[1]) {
      const ko = easeInOutCubic(seg(FLIGHT.tight.out, t)), kd = easeInOutCubic(seg(FLIGHT.tight.down, t));
      out.position.copy(start.p); out.position.z += FLIGHT.outBy * ko; out.position.x += start.side || 0; out.position.y += L * (1 - kd);
      out.quaternion.copy(upQ);
    } else if (t <= P.arc[1]) {
      p0.copy(start.p); if (tight) { p0.z += FLIGHT.outBy; p0.x += start.side || 0; } else p0.y += L;
      p3.copy(hp).addScaledVector(up, FLIGHT.hoverBy);
      p1.copy(p0); p1.z += FLIGHT.forward;
      p2.copy(p3).addScaledVector(up, FLIGHT.approachBy);
      const k = easeInOutCubic(seg(P.arc, t)), u = 1 - k;
      out.position.set(0, 0, 0)
        .addScaledVector(p0, u * u * u).addScaledVector(p1, 3 * u * u * k).addScaledVector(p2, 3 * u * k * k).addScaledVector(p3, k * k * k);
      s.copy(upQ).slerp(hq, k);
      bump.setFromAxisAngle(AX, -FLIGHT.tilt * Math.sin(Math.PI * k));
      out.quaternion.copy(s).multiply(bump);
    } else {
      p3.copy(hp).addScaledVector(up, FLIGHT.hoverBy);
      out.position.lerpVectors(p3, hp, easeInOutCubic(seg(FLIGHT.descend, t)));
      out.quaternion.copy(hq);
    }
  }
  out.door = a; out.dolly = dollyFactor(t);
  return out;
}

// A staggered neighbour in the same rank that overlaps this cassette in plan (the dense rows overlap by 4 mm) blocks the slide-out: step sideways, away
// from it, by the overlap. If neighbours block on both sides there is no room and the slide-out grazes them (<= ~4 mm at the side edge).
// others = deck-local start poses of all the OTHER cassettes. Returns start with `side` (m) set.
export function withSidestep(start, others) {
  let side = 0, blocked = 0;
  for (const o of others) {
    const dx = o.p.x - start.p.x, dz = o.p.z - start.p.z, dy = Math.abs(o.p.y - start.p.y);
    const ov = CASSETTE.w + 0.003 - Math.abs(dx);
    if (dy < 0.01 && dz > 0.008 && ov > 0) { const sgn = -Math.sign(dx); if (side && Math.sign(side) !== sgn) blocked = 1; side = sgn * (ov + 0.0015); }
  }
  return { ...start, side: blocked ? 0 : side };
}

// Shelf slot (shelf-local position + quaternion, as in shelf.js) -> deck-local start pose.
export function startFromShelf(position, quaternion) {
  return { p: position.clone().add(SHELF_TO_DECK), q: quaternion.clone() };
}
