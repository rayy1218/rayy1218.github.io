// Fixed camera: one framing from Ray's sketch, pointer parallax capped at 2 degrees yaw/pitch.
import { PerspectiveCamera, Vector3, Quaternion, Euler, MathUtils } from 'three';

export const CAMERA = {
  position: new Vector3(0, 1.75, 4.3),
  target: new Vector3(0, 1.28, 0),
  fov: 36,
  refAspect: 1.6, // below this the vertical fov widens so the sides of the framing are kept
  maxFov: 62,
  maxParallaxDeg: 2,
};

export function createCamera({ reducedMotion }) {
  const camera = new PerspectiveCamera(CAMERA.fov, 1.6, 0.1, 40);
  const base = new Quaternion();
  const offset = new Quaternion();
  const pointer = { x: 0, y: 0 }; // -1..1
  const cur = { x: 0, y: 0 };
  const max = MathUtils.degToRad(CAMERA.maxParallaxDeg);

  function frame(aspect) {
    const t = Math.tan(MathUtils.degToRad(CAMERA.fov) / 2);
    const widen = Math.max(1, CAMERA.refAspect / aspect);
    camera.fov = Math.min(CAMERA.maxFov, MathUtils.radToDeg(2 * Math.atan(t * widen)));
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    // Narrow screens crop the sides, so slide the whole framing left onto the shelf (the right third is the panel).
    const shift = -0.45 * Math.min(1, Math.max(0, (CAMERA.refAspect - aspect) / CAMERA.refAspect));
    camera.position.set(CAMERA.position.x + shift, CAMERA.position.y, CAMERA.position.z);
    camera.lookAt(CAMERA.target.x + shift, CAMERA.target.y, CAMERA.target.z);
    base.copy(camera.quaternion);
  }

  camera.position.copy(CAMERA.position);
  camera.lookAt(CAMERA.target);
  base.copy(camera.quaternion);

  function onMove(e) {
    pointer.x = MathUtils.clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
    pointer.y = MathUtils.clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
  }
  if (!reducedMotion) window.addEventListener('pointermove', onMove, { passive: true });

  return {
    camera,
    frame,
    pointer,
    // Smoothly eases towards the pointer; rotation only (no translation), so the view never leaves the frame.
    update(dt) {
      if (reducedMotion) return false;
      const k = 1 - Math.exp(-dt * 4);
      const px = cur.x, py = cur.y;
      cur.x += (pointer.x - cur.x) * k;
      cur.y += (pointer.y - cur.y) * k;
      offset.setFromEuler(new Euler(-cur.y * max, -cur.x * max, 0, 'YXZ'));
      camera.quaternion.copy(base).multiply(offset);
      return Math.abs(cur.x - px) + Math.abs(cur.y - py) > 1e-5;
    },
    dispose() { if (!reducedMotion) window.removeEventListener("pointermove", onMove); },
  };
}
