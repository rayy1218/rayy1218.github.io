// Pure timing + path maths for the insert animation (no three.js import, unit-tested in node). Deck-local metres, see deck.js.
//
// INSERT timeline (seconds; eject plays the very same timeline backwards, so the door, the path and the dolly all mirror):
//   open   0.00-0.30  door flips forward into the tray            close  0.78-1.00  door shuts
//   lift   0.00-0.16  cassette rises out of its shelf slot         arc    0.16-0.62  swings down in front of the deck, tape opening down
//   slide  0.62-0.80  cassette slides into the bay over the tray   dolly  0.00-0.70  camera dolly 0 -> 1
import { easeInOutCubic, easeOutCubic, clamp01 } from './tween.js';

export const FLIGHT = {
  total: 1.0,
  open: [0, 0.3], close: [0.78, 1.0],
  lift: [0, 0.16], arc: [0.16, 0.62], slide: [0.62, 0.8],
  dolly: [0, 0.7],
  liftBy: [0, 0.075, 0.012],        // straight up out of the slot (a cassette is 0.063 tall: this clears its neighbours)
  tilt: 0.3,                        // rad of extra pitch at the middle of the arc
};

const seg = ([a, b], t) => clamp01((t - a) / (b - a));
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
function bezier(p0, p1, p2, p3, k) {
  const u = 1 - k, a = u * u * u, b = 3 * u * u * k, c = 3 * u * k * k, d = k * k * k;
  return [0, 1, 2].map((i) => a * p0[i] + b * p1[i] + c * p2[i] + d * p3[i]);
}

// Door opening angle factor 0..1 at time t.
export const doorFactor = (t) => easeInOutCubic(seg(FLIGHT.open, t)) - easeInOutCubic(seg(FLIGHT.close, t));
export const dollyFactor = (t) => easeInOutCubic(seg(FLIGHT.dolly, t));

// Cassette centre at time t. start = deck-local centre in the shelf slot, stage = centre on the open tray, slot = centre when loaded.
// Returns {pos:[x,y,z], arc: 0..1 progress of the swing (drives the orientation blend and the pitch bump)}.
export function cassettePose(t, start, stage, slot) {
  const lifted = add3(start, FLIGHT.liftBy);
  const arc = easeInOutCubic(seg(FLIGHT.arc, t));
  let pos;
  if (t <= FLIGHT.lift[1]) pos = lerp3(start, lifted, easeOutCubic(seg(FLIGHT.lift, t)));
  else if (t <= FLIGHT.arc[1]) pos = bezier(lifted, add3(lifted, [0, 0.02, 0.12]), add3(stage, [0, 0.12, 0]), stage, arc);
  else pos = lerp3(stage, slot, easeInOutCubic(seg(FLIGHT.slide, t)));
  return { pos, arc };
}
