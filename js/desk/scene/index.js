// Desk scene core (Task 4). Public contract: createDeskScene(...) -> DeskScene (see global-constraints.md).
//
// EXTENSION API for Tasks 5-7 (reachable via the returned `scene.ctx`, also passed to builders). World units: see room.js header.
//   ctx.anchors.shelf / ctx.anchors.deck   Groups to attach cassettes (Task 5) and the tape deck (Task 6) to
//   ctx.rig                                camera rig: rig.setDolly(0..1) for the insert dolly (Task 7), rig.dolly getter
//   ctx.q                                  shared quality object {quality, high, maxPixelRatio, shadowMapSize, bloom, antialias}
//   ctx.camera / scene / renderer / lights / room / container / projects / reducedMotion
//   ctx.emit(evt, payload, info)           fire 'hover' | 'select' to listeners registered with scene.on; 'select' info = {source: 'keyboard'|'pointer'|'touch'}
//
// CASSETTES (Task 5, see shelf.js / cassette.js headers for the full API)
//   ctx.shelf = {group, cassettes: Map<slug, Group>, homes: Map<slug, {position, quaternion}>, slots, pickables, returnHome(slug)}   one cassette per project, projects.json order
//   scene.debug() -> {cassettes, meshes, cassetteMeshes, sizes, world}   read-only snapshot for smoke tests; also reachable without a handle as
//                    document.getElementById('scene').__deskDebug() (main.js does not expose the scene)
//
// INTERACTION (Task 7, see interaction.js): ctx.interaction = {setHover, hover, buttons}; pointer/touch/keyboard raycasting, hidden proxy <button>s in #scene.
//
// DECK + INSERT/EJECT (Task 6, see deck.js / loader.js / flight.js headers)
//   ctx.deck = {group, slotTransform, stagingTransform, setDoor, setLoaded, loadedGroup, update, spin, ...}   the tape deck on ctx.anchors.deck
//   ctx.loader = {insert(slug), eject(), loaded, busy}    scene.insert/eject delegate to it: serialised, ~1 s, resolve when the motion has finished;
//                                                         `loaded` is the intended state (set when the call is made). The camera dolly (ctx.rig.setDolly 0..1)
//                                                         is 1 while a cassette is loaded. Reduced motion: 2 x 140 ms fade swap, no flight, no dolly.
//   scene.debug().deck = {loaded, busy, inDeck, door, spin, dolly}; #scene.__deskCtx = ctx (ctx.motionScale slows the animation for screenshots)
//
// RENDER LOOP CONTRACT
//   ctx.addUpdate(fn) -> remove()          fn(dt, t) runs every loop tick. Return value: true = "I changed something this tick and
//                                          want another tick". dt is seconds, t is seconds since page start.
//                                          Settle rule: on the tick where the last active updater returns false, the loop renders ONE
//                                          more frame with shadows refreshed (the updater just applied its final pose), then idles
//                                          (reduced motion) or carries on (normal motion). The policy is in loop.js nextFrameDecision.
//                                          Example: a tween returns t < 1 each tick; when t reaches 1 it sets the final pose and
//                                          returns false; that final pose is still drawn, shadows included.
//   Normal motion:   the loop renders every frame (animated grain) but is paused while the tab is hidden
//                    (visibilitychange) or the canvas is off-screen (IntersectionObserver), and resumes on return.
//   Window open:     scene.setCovered(true) (main.js, while a post/dock window is open) behaves like reduced motion: on-demand only.
//   Idle visible:    normal motion renders at most GRAIN_FPS (24) frames/s unless something moves.
//   Reduced motion:  no continuous loop. A frame is rendered only on demand: ctx.requestRender(), a resize, or while any
//                    update function returns true. Grain is static.
//   Shadows:         renderer.shadowMap.autoUpdate is false. Shadow maps are re-rendered on the first frame, on resize,
//                    on ctx.invalidateShadows() (call it after moving a shadow caster once), and on every frame in which an
//                    update function returned true (moving cassettes / deck parts). Hover glow etc. does not need it.
//   ctx.requestRender() only redraws; ctx.invalidateShadows() redraws AND refreshes shadows.
import { Scene, Box3, Vector3, Quaternion } from 'three';
import { createRenderer, qualitySettings } from './renderer.js';
import { createCamera } from './camera.js';
import { buildRoom } from './room.js';
import { nextFrameDecision, GRAIN_FPS } from './loop.js';
import { populateShelf } from './shelf.js';
import { labelFontsReady, labelFontLoaded } from './label.js';
import { createDeck } from './deck.js';
import { createLoader } from './loader.js';
import { createInteraction } from './interaction.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export async function createDeskScene({ container, projects = [], quality = 'high', reducedMotion = false, onProgress = () => {} } = {}) {
  let last = 0;
  const progress = (p) => { p = Math.min(1, Math.max(last, p)); if (p > last || p === 1) { last = p; onProgress(p); } };
  const yieldUi = () => new Promise((r) => setTimeout(r, 0));

  const q = qualitySettings(quality);
  const scene = new Scene();
  const listeners = { hover: [], select: [] };
  const updates = new Set();
  let covered = false, lastRender = -1e9, disposed = false, dirty = true, shadowsDirty = true, wasActive = false, raf = 0, loader = null, interaction = null;
  let tabVisible = typeof document === 'undefined' || !document.hidden, onScreen = true;
  let rend = null, cam = null, ro = null, io = null, canvasEl = null;
  let size = { w: 0, h: 0 };

  const canRun = () => !disposed && tabVisible && onScreen;
  const start = () => { if (!raf && canRun() && rend?.composer) { prev = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  let prev = 0;

  const ctx = {
    container, projects, q, reducedMotion, scene, anchors: {}, lights: {},
    addUpdate(fn) { updates.add(fn); dirty = true; start(); return () => updates.delete(fn); },
    requestRender() { dirty = true; start(); },
    invalidateShadows() { shadowsDirty = true; dirty = true; start(); },
    emit(evt, payload, info) { for (const cb of listeners[evt] || []) cb(payload, info); },
  };

  function frame(now) {
    raf = 0;
    if (!canRun()) return;
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    const moving = cam.update(dt);
    let active = false;
    for (const fn of updates) if (fn(dt, now / 1000)) active = true;
    const grainDue = now - lastRender >= 1000 / GRAIN_FPS - 4; // the grain is the only thing animating when idle: cap it
    const d = nextFrameDecision({ active, wasActive, moving, dirty, shadowsDirty, reducedMotion, covered, grainDue });
    wasActive = active;
    if (d.render) {
      if (d.shadows) { rend.renderer.shadowMap.needsUpdate = true; shadowsDirty = false; }
      rend.render(now / 1000);
      lastRender = now;
      dirty = false;
    }
    if (d.schedule) raf = requestAnimationFrame(frame);
  }

  function onResize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (w === size.w && h === size.h) return;
    size = { w, h };
    const s = rend.resize();
    cam.frame(s.width / s.height);
    shadowsDirty = dirty = true;
    start();
  }
  const onVisibility = () => { tabVisible = !document.hidden; if (tabVisible) { dirty = true; start(); } else stop(); };
  const onRestored = () => { ctx.env = scene.environment = rend.makeEnv(); shadowsDirty = dirty = true; start(); };

  function teardown() {
    if (disposed) return;
    disposed = true;
    stop();
    ro?.disconnect(); io?.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    canvasEl?.removeEventListener('webglcontextrestored', onRestored);
    interaction?.dispose();
    cam?.dispose();
    loader?.dispose();
    updates.clear();
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
        m.dispose();
      }
      o.shadow?.map?.dispose?.();
    });
    ctx.shelf?.dispose();
    rend?.dispose();
  }

  try {
    rend = createRenderer({ container, q, reducedMotion });
    canvasEl = rend.renderer.domElement;
    progress(0.1);
    await yieldUi();

    cam = createCamera({ reducedMotion, coarse: !!window.matchMedia?.('(pointer: coarse)').matches });
    ctx.renderer = rend.renderer; ctx.env = rend.env; ctx.camera = cam.camera; ctx.rig = cam;
    progress(0.3);
    await yieldUi();

    const room = buildRoom(ctx);
    ctx.anchors = room.anchors; ctx.lights = room.lights; ctx.room = room;
    const fontOk = await labelFontsReady(); // the bundled label font is local and small; labels are painted once, in it
    ctx.deck = createDeck(q.quality);
    ctx.anchors.deck.add(ctx.deck.group);
    ctx.shelf = populateShelf(ctx);
    loader = ctx.loader = createLoader(ctx, ctx.deck);
    interaction = ctx.interaction = createInteraction(ctx);
    ctx.invalidateShadows();
    if (!fontOk) labelFontLoaded().then((ok) => { if (!ok || disposed) return; for (const c of ctx.shelf.cassettes.values()) c.userData.label.redraw(); ctx.requestRender(); }); // timed out: repaint if it still arrives
    progress(0.6);
    await yieldUi();

    rend.build(scene, cam.camera);
    size = { w: container.clientWidth, h: container.clientHeight };
    cam.frame(rend.state.width / rend.state.height);
    await rend.renderer.compileAsync(scene, cam.camera); // programs compile off the main thread so the login dots keep moving
    progress(0.85);

    ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(container);
    io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((e) => { onScreen = e[e.length - 1].isIntersecting; if (onScreen) { dirty = true; start(); } else stop(); }) : null;
    io?.observe(container);
    document.addEventListener('visibilitychange', onVisibility);
    canvasEl.addEventListener('webglcontextrestored', onRestored);

    // First frame must really be rendered before progress reaches 1.
    rend.renderer.shadowMap.needsUpdate = true; shadowsDirty = false;
    rend.render(0);
    dirty = false;
    await nextFrame();
    start();
    progress(1);
  } catch (e) {
    teardown();
    throw e;
  }

  // Read-only snapshot for smoke tests. `sizes[slug]` = cassette size in metres with its lean/yaw removed; `world[slug]` = world-space bounding box
  // [minx,miny,minz,maxx,maxy,maxz] (all must sit on the shelf: x within the board, y above the board top, z in front of the wall).
  const debug = () => {
    const sizes = {}, world = {};
    const box = new Box3(), v = new Vector3(), q0 = new Quaternion();
    for (const [slug, c] of ctx.shelf?.cassettes ?? []) {
      scene.updateMatrixWorld(true);
      box.setFromObject(c); world[slug] = [...box.min.toArray(), ...box.max.toArray()].map((n) => +n.toFixed(4));
      const q = c.quaternion.clone(); c.quaternion.copy(q0); c.updateMatrixWorld(true);
      box.setFromObject(c).getSize(v); sizes[slug] = v.toArray().map((n) => +n.toFixed(4));
      c.quaternion.copy(q); c.updateMatrixWorld(true);
    }
    let n = 0, cn = 0;
    scene.traverse((o) => { if (o.isMesh && o.visible) n++; });
    ctx.shelf?.group.traverse((o) => { if (o.isMesh) cn++; });
    const dk = ctx.deck;
    return { cassettes: [...(ctx.shelf?.cassettes.keys() ?? [])], meshes: n, cassetteMeshes: cn, sizes, world,
      ring: interaction?.ring ?? null,
      deck: dk ? { loaded: loader?.loaded ?? null, busy: !!loader?.busy, inDeck: dk.loadedGroup?.userData.slug ?? null, door: +dk.door.rotation.x.toFixed(3), spin: +dk.spin.toFixed(3), dolly: +ctx.rig.dolly.toFixed(3) } : null };
  };
  container.__deskDebug = debug;
  container.__deskCtx = ctx; // debugging/screenshot hook (ctx.motionScale slows the insert animation)

  return {
    on(evt, cb) { (listeners[evt] ||= []).push(cb); },
    setHover(slug) { interaction.setHover(slug); }, // programmatic: lifts the cassette, emits nothing (see interaction.js)
    insert: (slug) => loader.insert(slug).finally(() => interaction?.refresh()),   // see loader.js: serialised, resolves when the motion has finished
    focusCassette: (slug, opts) => interaction.focusProxy(slug, opts), // Task 10a: focus a cassette's proxy button, {ring} forces the keyboard ring on/off
    eject: () => loader.eject().finally(() => interaction?.refresh()),
    // An opaque window covers the scene: stop the continuous loop (render on demand only) until it is uncovered.
    setCovered(c) { c = !!c; if (c === covered) return; covered = c; if (!covered) dirty = true; start(); },
    get covered() { return covered; },
    get loaded() { return loader ? loader.loaded : null; },
    get hover() { return interaction ? interaction.hover : null; },
    get ctx() { return ctx; },
    debug,
    dispose: teardown,
  };
}
