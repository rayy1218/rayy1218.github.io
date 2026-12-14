import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

// Resolve the browser import map ('three', 'three/addons/') to the vendored copy.
const vendor = pathToFileURL(path.resolve('vendor/three') + '/').href;
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, next) {
  if (s === 'three') return { url: ${JSON.stringify(vendor)} + 'three.module.js', shortCircuit: true };
  if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(vendor)} + 'addons/' + s.slice(13), shortCircuit: true };
  return next(s, c);
}`));

const { createCamera, CAMERA } = await import('../../js/desk/scene/camera.js');
const { qualitySettings } = await import('../../js/desk/scene/renderer.js');
const THREE = await import('three');

test('quality tiers', () => {
  const hi = qualitySettings('high'), lo = qualitySettings('low');
  assert.deepEqual([hi.bloom, hi.antialias, hi.shadowMapSize, hi.maxPixelRatio], [true, true, 2048, 2]);
  assert.deepEqual([lo.bloom, lo.antialias, lo.shadowMapSize, lo.maxPixelRatio], [false, false, 1024, 1.5]);
});

test('camera: fixed framing, wide aspect keeps base fov, narrow widens but is capped', () => {
  const { camera, frame, dispose } = createCamera({ reducedMotion: true });
  frame(1.6);
  assert.equal(camera.fov, CAMERA.fov);
  frame(0.46);
  assert.ok(camera.fov > CAMERA.fov && camera.fov <= CAMERA.maxFov);
  dispose();
});

test('camera: parallax never exceeds 2 degrees yaw/pitch; reduced motion has none', () => {
  global.window = { innerWidth: 1000, innerHeight: 800, addEventListener(t, cb) { this.cb = cb; }, removeEventListener() {} };
  const cam = createCamera({ reducedMotion: false });
  cam.frame(1.6);
  const base = cam.camera.quaternion.clone();
  global.window.cb({ clientX: 0, clientY: 800 }); // far corner
  for (let i = 0; i < 200; i++) cam.update(0.05);
  const deg = THREE.MathUtils.radToDeg(base.angleTo(cam.camera.quaternion));
  assert.ok(deg > 1.5 && deg <= 2 * Math.SQRT2 + 0.01, `angle ${deg}`);
  cam.dispose();

  const still = createCamera({ reducedMotion: true });
  still.frame(1.6);
  const q0 = still.camera.quaternion.clone();
  assert.equal(still.update(0.1), false);
  assert.ok(q0.equals(still.camera.quaternion));
  delete global.window;
});
