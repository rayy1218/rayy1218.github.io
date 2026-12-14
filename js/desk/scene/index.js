// Desk scene core (Task 4). Public contract: createDeskScene(...) -> DeskScene (see global-constraints.md).
//
// Extension points for Tasks 5-7 (all reachable via the returned `scene.ctx`, and passed to builders):
//   ctx.anchors.shelf   Group on the shelf board (Task 5: cassettes)
//   ctx.anchors.deck    Group on the desk (Task 6: tape deck)
//   ctx.addUpdate(fn)   register fn(dt, t) called every frame; returns an unregister function
//   ctx.requestRender() force a frame (needed when reducedMotion has paused the loop)
//   ctx.q               shared quality object {quality, high, maxPixelRatio, shadowMapSize, bloom, antialias}
//   ctx.camera / ctx.scene / ctx.renderer / ctx.lights / ctx.container
//   ctx.emit(evt, payload) / the `on` method: 'hover' | 'select'
import { Scene } from 'three';
import { createRenderer, qualitySettings } from './renderer.js';
import { createCamera } from './camera.js';
import { buildRoom } from './room.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export async function createDeskScene({ container, projects = [], quality = 'high', reducedMotion = false, onProgress = () => {} } = {}) {
  let last = 0;
  const progress = (p) => { p = Math.min(1, Math.max(last, p)); if (p > last || p === 1) { last = p; onProgress(p); } };
  const yieldUi = () => new Promise((r) => setTimeout(r, 0));

  const q = qualitySettings(quality);
  const scene = new Scene();
  const listeners = { hover: [], select: [] };
  const updates = new Set();
  let disposed = false, dirty = true, raf = 0, loaded = null, hover = null;

  const rend = createRenderer({ container, q, reducedMotion });
  progress(0.1);
  await yieldUi();

  const cam = createCamera({ reducedMotion });
  const ctx = {
    container, projects, q, reducedMotion, scene,
    renderer: rend.renderer, env: rend.env, camera: cam.camera,
    anchors: {}, lights: {},
    addUpdate(fn) { updates.add(fn); dirty = true; return () => updates.delete(fn); },
    requestRender() { dirty = true; },
    emit(evt, payload) { for (const cb of listeners[evt] || []) cb(payload); },
  };
  progress(0.3);
  await yieldUi();

  const room = buildRoom(ctx);
  ctx.anchors = room.anchors; ctx.lights = room.lights; ctx.room = room;
  progress(0.7);
  await yieldUi();

  rend.build(scene, cam.camera);
  cam.frame(rend.state.width / rend.state.height);
  progress(0.85);

  const onResize = () => { const s = rend.resize(); cam.frame(s.width / s.height); dirty = true; };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
  ro?.observe(container);
  window.addEventListener('resize', onResize);

  // Animation loop: continuous unless reducedMotion (then render on demand: static grain, no parallax).
  let prev = performance.now();
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    let moving = cam.update(dt);
    for (const fn of updates) fn(dt, now / 1000);
    if (!reducedMotion || dirty || moving || updates.size) {
      rend.render(now / 1000);
      dirty = false;
    }
  };

  // First frame must really be rendered before progress reaches 1.
  rend.render(0);
  await nextFrame();
  raf = requestAnimationFrame(frame);
  progress(1);

  return {
    on(evt, cb) { (listeners[evt] ||= []).push(cb); },
    // Placeholders until Tasks 5-7; keep contract behaviour (loaded getter, promises).
    setHover(slug) { hover = slug ?? null; dirty = true; },
    async insert(slug) { loaded = slug; dirty = true; },
    async eject() { loaded = null; dirty = true; },
    get loaded() { return loaded; },
    get hover() { return hover; },
    get ctx() { return ctx; },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      cam.dispose();
      updates.clear();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
          for (const k of ['map', 'roughnessMap', 'bumpMap', 'normalMap', 'emissiveMap']) m[k]?.dispose?.();
          m.dispose();
        }
        o.shadow?.map?.dispose?.();
      });
      rend.dispose();
    },
  };
}
