// Fixed camera: one framing from Ray's sketch, pointer parallax capped at 2 degrees yaw/pitch.
// The rig is exposed as ctx.rig. Task 7's insert dolly = rig.setDolly(0..1); it survives resizes because frame()
// rebuilds the pose from the base pose + shift + dolly every time.
import { PerspectiveCamera, Vector3, Quaternion, Euler, MathUtils } from 'three';

// Metres. The shelf is ~1.5 m from the lens, so at 16:10 the view is ~1.12 m wide at the shelf: ~1140 px per metre
// at 1280 px, i.e. a 100 mm cassette face is ~114 CSS px wide. On a 390 px phone the fov widens (cap maxFov) to about 0.70 m
// wide at the shelf, so the same cassette is ~55 CSS px.
export const CAMERA = {
  position: new Vector3(0, 1.2, 1.62),
  target: new Vector3(0, 0.95, 0.1),
  fov: 25,
  refAspect: 1.6, // below this the vertical fov widens so the sides of the framing are kept
  maxFov: 52,
  maxParallaxDeg: 2,
  shelfShiftX: -0.14, // phones slide the whole framing onto the shelf centre (the panel is hidden/stacked there)
  dolly: { position: new Vector3(0, -0.06, -0.3), target: new Vector3(0, -0.1, 0.08) }, // full dolly offsets: eases in during insert, back on eject
};

// The side panel only exists in wide landscape viewports. This is the single source of truth: trackSidePanel() evaluates the query and mirrors
// the result as the class `desk-side-panel` on <html>; css/desk-panel.css keys off that class only (the bottom sheet is the default).
// With the side panel the camera must not slide the framing towards it, so the shelf stays clear of the panel including a hovered (lifted)
// cassette; in the bottom-sheet layouts the shelf is centred instead.
// Two ways in: a wide-enough window that is not squarish, or a short landscape window (a phone held sideways, e.g. 844x390 and 740x360), where the
// aspect is >= 1.6 so the fov is not widened and the shelf keeps the same proportions as on a desktop; a bottom sheet there would cover the deck.
export const SIDE_PANEL_QUERY = '(min-width: 768px) and (min-aspect-ratio: 5/4), (min-width: 700px) and (min-aspect-ratio: 8/5)';
export const SIDE_PANEL_CLASS = 'desk-side-panel';

// Toggles SIDE_PANEL_CLASS on `root` now and whenever the query changes. Returns {matches, dispose()}.
export function trackSidePanel(win = typeof window !== 'undefined' ? window : null, root = win?.document?.documentElement) {
  const mq = win?.matchMedia?.(SIDE_PANEL_QUERY);
  if (!mq || !root) return { get matches() { return false; }, dispose() {} };
  const apply = () => root.classList.toggle(SIDE_PANEL_CLASS, !!mq.matches);
  apply();
  mq.addEventListener?.('change', apply);
  return { get matches() { return !!mq.matches; }, dispose() { mq.removeEventListener?.('change', apply); root.classList.remove(SIDE_PANEL_CLASS); } };
}

export function createCamera({ reducedMotion, coarse = false }) {
  const camera = new PerspectiveCamera(CAMERA.fov, 1.6, 0.05, 30);
  const base = new Quaternion();
  const offset = new Quaternion();
  const euler = new Euler(0, 0, 0, 'YXZ');
  const pointer = { x: 0, y: 0 }; // -1..1
  const cur = { x: 0, y: 0 };
  const max = MathUtils.degToRad(CAMERA.maxParallaxDeg);
  const parallax = !reducedMotion && !coarse; // touch drags would sway the view while scrolling
  const sidePanel = trackSidePanel();
  let shift = 0, dolly = 0, dollyScale = 1;
  const tmpP = new Vector3(), tmpT = new Vector3();

  function pose() {
    tmpP.copy(CAMERA.position).addScaledVector(CAMERA.dolly.position, dolly * dollyScale); tmpP.x += shift;
    tmpT.copy(CAMERA.target).addScaledVector(CAMERA.dolly.target, dolly * dollyScale); tmpT.x += shift;
    camera.position.copy(tmpP);
    camera.lookAt(tmpT);
    base.copy(camera.quaternion);
  }

  function frame(aspect) {
    const t = Math.tan(MathUtils.degToRad(CAMERA.fov) / 2);
    const widen = Math.max(1, CAMERA.refAspect / aspect);
    camera.fov = Math.min(CAMERA.maxFov, MathUtils.radToDeg(2 * Math.atan(t * widen)));
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    dollyScale = Math.min(1, aspect / CAMERA.refAspect); // narrow screens keep the shelf in view: the dolly shrinks with the aspect
    shift = sidePanel.matches ? 0 : CAMERA.shelfShiftX * Math.min(1, Math.max(0, (CAMERA.refAspect - aspect) / CAMERA.refAspect) * 2);
    pose();
  }

  pose();

  function onMove(e) {
    pointer.x = MathUtils.clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
    pointer.y = MathUtils.clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
  }
  if (parallax) window.addEventListener('pointermove', onMove, { passive: true });

  return {
    camera,
    frame,
    pointer,
    get dolly() { return dolly; },
    setDolly(v) { dolly = MathUtils.clamp(v, 0, 1); pose(); },
    // Eases towards the pointer; rotation only. Returns true while it is still moving (the loop needs a frame).
    update(dt) {
      if (!parallax) return false;
      const k = 1 - Math.exp(-dt * 4);
      const px = cur.x, py = cur.y;
      cur.x += (pointer.x - cur.x) * k;
      cur.y += (pointer.y - cur.y) * k;
      euler.set(-cur.y * max, -cur.x * max, 0);
      offset.setFromEuler(euler);
      camera.quaternion.copy(base).multiply(offset);
      return Math.abs(cur.x - px) + Math.abs(cur.y - py) > 1e-5;
    },
    dispose() { sidePanel.dispose(); if (parallax) window.removeEventListener('pointermove', onMove); },
  };
}
