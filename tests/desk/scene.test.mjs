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

const { createCamera, CAMERA, trackSidePanel, SIDE_PANEL_QUERY, SIDE_PANEL_CLASS } = await import('../../js/desk/scene/camera.js');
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
  assert.ok(Math.abs(camera.fov - CAMERA.fov) < 1e-9);
  frame(0.46);
  assert.ok(camera.fov > CAMERA.fov && camera.fov <= CAMERA.maxFov);
  dispose();
});

test('camera: dolly survives frame() and coarse pointers get no parallax', () => {
  const rig = createCamera({ reducedMotion: false, coarse: true });
  rig.frame(1.6);
  const z0 = rig.camera.position.z;
  rig.setDolly(1);
  rig.frame(1.6);
  assert.ok(rig.camera.position.z < z0 - 0.25);
  rig.setDolly(5);
  assert.equal(rig.dolly, 1);
  assert.equal(rig.update(0.1), false);
});

test('camera: parallax never exceeds 2 degrees yaw/pitch; reduced motion has none', () => {
  global.window = { innerWidth: 1000, innerHeight: 800, addEventListener(t, cb) { this.cb = cb; }, removeEventListener() {} };
  const cam = createCamera({ reducedMotion: false });
  cam.frame(1.6);
  const base = cam.camera.quaternion.clone();
  global.window.cb({ clientX: 0, clientY: 800 }); // far corner
  for (let i = 0; i < 200; i++) cam.update(0.05);
  const e = new THREE.Euler().setFromQuaternion(base.clone().invert().multiply(cam.camera.quaternion), 'YXZ');
  const yaw = Math.abs(THREE.MathUtils.radToDeg(e.y)), pitch = Math.abs(THREE.MathUtils.radToDeg(e.x));
  assert.ok(yaw > 1.5 && yaw <= 2.001, `yaw ${yaw}`);
  assert.ok(pitch > 1.5 && pitch <= 2.001, `pitch ${pitch}`);
  cam.dispose();

  const still = createCamera({ reducedMotion: true });
  still.frame(1.6);
  const q0 = still.camera.quaternion.clone();
  assert.equal(still.update(0.1), false);
  assert.ok(q0.equals(still.camera.quaternion));
  delete global.window;
});

test('nextFrameDecision: settle frame, reduced motion idling, hidden', async () => {
  const { nextFrameDecision: d } = await import('../../js/desk/scene/loop.js');
  // reduced motion idle: nothing
  assert.deepEqual(d({ reducedMotion: true }), { render: false, shadows: false, schedule: false });
  // active updater: render, shadows, keep going
  assert.deepEqual(d({ reducedMotion: true, active: true, wasActive: true }), { render: true, shadows: true, schedule: true });
  // settle tick: render once more with shadows, then stop
  assert.deepEqual(d({ reducedMotion: true, wasActive: true }), { render: true, shadows: true, schedule: false });
  // the tick after settling idles again
  assert.equal(d({ reducedMotion: true }).render, false);
  // normal motion renders every frame; shadows only when asked
  assert.deepEqual(d({}), { render: true, shadows: false, schedule: true });
  assert.equal(d({ shadowsDirty: true }).shadows, true);
  assert.equal(d({ wasActive: true }).shadows, true);
  // on-demand render under reduced motion refreshes shadows only if invalidated
  assert.deepEqual(d({ reducedMotion: true, dirty: true }), { render: true, shadows: false, schedule: false });
  // hidden never renders or schedules
  assert.deepEqual(d({ hidden: true, active: true }), { render: false, shadows: false, schedule: false });
});

test('side panel decision: one query, mirrored as a class on <html>, live on change, removed on dispose', () => {
  const classes = new Set();
  const root = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), remove: (c) => classes.delete(c) } };
  let listener = null;
  const mq = { matches: true, addEventListener: (t, f) => { if (t === 'change') listener = f; }, removeEventListener: () => { listener = null; } };
  const asked = [];
  const win = { matchMedia: (q) => { asked.push(q); return mq; }, document: { documentElement: root } };
  const t = trackSidePanel(win);
  assert.deepEqual(asked, [SIDE_PANEL_QUERY]);
  assert.equal(SIDE_PANEL_CLASS, 'desk-side-panel');
  assert.ok(classes.has('desk-side-panel') && t.matches);
  mq.matches = false; listener();
  assert.ok(!classes.has('desk-side-panel') && !t.matches);
  mq.matches = true; listener();
  assert.ok(classes.has('desk-side-panel'));
  t.dispose();
  assert.ok(!classes.has('desk-side-panel') && listener === null);
  assert.equal(trackSidePanel({}).matches, false, 'no matchMedia: sheet layout');
});

test('loop policy: covered scene renders on demand only; idle grain is capped; hidden never renders', async () => {
  const { nextFrameDecision, GRAIN_FPS } = await import('../../js/desk/scene/loop.js');
  assert.equal(GRAIN_FPS, 24);
  // idle, visible: only when the grain is due; keeps polling
  assert.deepEqual(nextFrameDecision({ grainDue: true }), { render: true, shadows: false, schedule: true });
  assert.deepEqual(nextFrameDecision({ grainDue: false }), { render: false, shadows: false, schedule: true });
  // covered: nothing renders or schedules by itself, grain or not
  assert.deepEqual(nextFrameDecision({ covered: true, grainDue: true }), { render: false, shadows: false, schedule: false });
  // ...but on-demand work still draws: dirty, moving, an updater, the settle tick
  assert.equal(nextFrameDecision({ covered: true, dirty: true }).render, true);
  assert.equal(nextFrameDecision({ covered: true, moving: true }).schedule, true);
  const act = nextFrameDecision({ covered: true, active: true, grainDue: false });
  assert.deepEqual([act.render, act.shadows, act.schedule], [true, true, true]);
  assert.equal(nextFrameDecision({ covered: true, wasActive: true, active: false }).render, true);
  // a moving camera or updater keeps full rate even when the grain is not due
  assert.equal(nextFrameDecision({ moving: true, grainDue: false }).render, true);
  assert.deepEqual(nextFrameDecision({ hidden: true, dirty: true, grainDue: true }), { render: false, shadows: false, schedule: false });
  // reduced motion is unchanged
  assert.deepEqual(nextFrameDecision({ reducedMotion: true }), { render: false, shadows: false, schedule: false });
});
