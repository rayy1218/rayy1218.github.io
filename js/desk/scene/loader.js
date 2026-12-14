// Insert / eject controller (Task 6): moves a cassette between its shelf slot and the deck, serialised.
//
//   createLoader(ctx, deck, {timeScale}) -> {insert(slug), eject(), loaded, busy, dispose()}
//   insert(slug)  resolves when the motion has finished. If another cassette is loaded it is ejected first. No-op for an unknown slug or the
//                 one already loaded. eject() resolves when the cassette is back at its exact home transform. Calls queue up (a promise chain),
//                 so calling them twice in quick succession can never corrupt state. `loaded` reports the INTENDED state (the slug of the last
//                 insert that was asked for, null after an eject), `busy` is true while anything is moving or queued.
//   Normal motion: ~1 s (flight.js): lift out of the slot, swing down in front of the deck, slide in over the open tray, door closes, reels
//                 spin up; ctx.rig.setDolly() eases 0 -> 1 on insert and back on eject (the dolly stays at 1 while loaded). Eject = the same
//                 timeline backwards.
//   ctx.motionScale (default 1) slows the motion for screenshots/debugging (e.g. 0.05); ctx is reachable as #scene.__deskCtx.
//   Reduced motion: no flight, no dolly: the cassette fades out of the shelf and into the deck (2 x 140 ms), the door stays shut, reels stay still.
import { Matrix4, Vector3, Quaternion } from 'three';
import { tween, createTimeline, linear, easeInOutCubic, clamp01 } from './tween.js';
import { FLIGHT, cassettePose, doorFactor, dollyFactor } from './flight.js';
import { DECK } from './deck.js';

const FADE_S = 0.14;

// Replaces every material of `obj` with a transparent clone so it can fade without touching the shared shell materials.
function fadable(obj) {
  const saved = [];
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const orig = m.material, clone = orig.clone();
    clone.transparent = true; clone.userData = { ...orig.userData, baseOpacity: orig.opacity };
    saved.push([m, orig, clone]); m.material = clone;
  });
  return {
    set(a) { for (const [, , c] of saved) c.opacity = c.userData.baseOpacity * a; },
    restore() { for (const [m, orig, c] of saved) { m.material = orig; c.dispose(); } saved.length = 0; },
  };
}

export function createLoader(ctx, deck, { timeScale = 1 } = {}) { // timeScale: tests run the motion faster
  const { reducedMotion } = ctx;
  let intended = null;    // what `loaded` reports
  let current = null;     // slug physically in the deck (or on its way in)
  let pending = 0, disposed = false, queue = Promise.resolve();
  const running = new Set();
  let spinTarget = 0, spinCur = 0;

  // Persistent updater: eases the reel speed and advances the deck animation. Returns false: normal motion renders every frame anyway.
  const stopSpin = reducedMotion ? () => {} : ctx.addUpdate((dt, t) => {
    spinCur += (spinTarget - spinCur) * Math.min(1, dt * 3);
    if (Math.abs(spinTarget - spinCur) < 0.002) spinCur = spinTarget;
    deck.spin = spinCur;
    deck.update(dt, t);
    return false;
  });

  const run = (opts) => {
    // Wall-clock time, not the loop's clamped dt: a slow frame (software GL, busy tab) must not stretch the motion.
    const drive = (fn) => {
      let last = performance.now() / 1000;
      const remove = ctx.addUpdate((dt, t) => { const d = Math.max(0, t - last) * timeScale * (ctx.motionScale ?? 1); last = t; const keep = fn(d); if (!keep) remove(); return keep; }); // updaters persist until removed
      return remove;
    };
    const t = tween({ ...opts, drive });
    running.add(t); t.then(() => running.delete(t));
    return t;
  };

  const homeInDeck = (slug) => {
    const home = ctx.shelf.homes.get(slug);
    ctx.scene.updateMatrixWorld(true);
    const m = new Matrix4().compose(home.position, home.quaternion, new Vector3(1, 1, 1))
      .premultiply(ctx.shelf.group.matrixWorld).premultiply(new Matrix4().copy(deck.group.matrixWorld).invert());
    const p = new Vector3(), q = new Quaternion(), s = new Vector3();
    m.decompose(p, q, s);
    return { p, q };
  };

  // One flight: t runs 0 -> total (insert) or total -> 0 (eject, `reverse`).
  async function fly(c, start, reverse) {
    const stage = [DECK.staging.x, DECK.staging.y, DECK.staging.z], slot = [DECK.slot.x, DECK.slot.y, DECK.slot.z];
    const s0 = start.p.toArray(), qId = new Quaternion(), qTmp = new Quaternion(), qBump = new Quaternion(), ax = new Vector3(1, 0, 0);
    const tl = createTimeline([
      { at: 0, duration: FLIGHT.total, ease: linear, update: (k) => {
        const t = k * FLIGHT.total;
        const { pos, arc } = cassettePose(t, s0, stage, slot);
        c.position.set(pos[0], pos[1], pos[2]);
        qTmp.copy(start.q).slerp(qId, arc);
        qBump.setFromAxisAngle(ax, -FLIGHT.tilt * Math.sin(Math.PI * arc));
        c.quaternion.copy(qTmp).multiply(qBump);
        deck.setDoor(doorFactor(t) * DECK.door.open);
        ctx.rig.setDolly(dollyFactor(t));
      } },
    ]);
    await run({ from: reverse ? FLIGHT.total : 0, to: reverse ? 0 : FLIGHT.total, duration: FLIGHT.total, ease: linear, onUpdate: (t) => tl.seek(t / FLIGHT.total) });
  }

  async function fade(c, mid) {
    const f = fadable(c);
    await run({ from: 1, to: 0, duration: FADE_S, ease: linear, onUpdate: (a) => f.set(a) });
    mid();
    await run({ from: 0, to: 1, duration: FADE_S, ease: linear, onUpdate: (a) => f.set(a) });
    f.restore();
  }

  async function doInsert(slug) {
    const c = ctx.shelf.cassettes.get(slug);
    if (!c || disposed) return;
    current = slug;
    if (reducedMotion) {
      await fade(c, () => { deck.setLoaded(c); deck.restNeedles(); ctx.invalidateShadows(); });
    } else {
      deck.group.attach(c);                       // keeps its world pose; from here on it is animated in deck-local space
      const start = { p: c.position.clone(), q: c.quaternion.clone() };
      await fly(c, start, false);
      if (disposed) return;
      deck.setLoaded(c);
      spinTarget = 1;
    }
    ctx.invalidateShadows();
  }

  async function doEject() {
    const slug = current, c = slug && ctx.shelf.cassettes.get(slug);
    if (!c || disposed) { current = null; return; }
    spinTarget = 0;
    if (reducedMotion) {
      await fade(c, () => { deck.setLoaded(null); ctx.shelf.returnHome(slug); ctx.invalidateShadows(); });
    } else {
      deck.setLoaded(null); deck.group.attach(c); // out of the "loaded" state first (stops the spin), still at the slot pose
      c.position.set(DECK.slot.x, DECK.slot.y, DECK.slot.z); c.quaternion.identity();
      await fly(c, homeInDeck(slug), true);
      if (disposed) return;
      deck.setDoor(0); ctx.rig.setDolly(0);
      ctx.shelf.returnHome(slug);                 // the exact home transform, not an approximation
    }
    current = null;
    ctx.invalidateShadows();
  }

  const enqueue = (fn) => {
    pending++;
    const p = queue.then(() => (disposed ? undefined : fn())).finally(() => { pending--; });
    queue = p.catch(() => {});
    return p;
  };

  return {
    insert(slug) {
      if (disposed || !ctx.shelf.cassettes.has(slug) || intended === slug) return intended === slug ? queue.then(() => {}) : Promise.resolve();
      intended = slug;
      return enqueue(async () => { if (current && current !== slug) await doEject(); if (current !== slug) await doInsert(slug); });
    },
    eject() {
      if (disposed) return Promise.resolve();
      intended = null;
      return enqueue(async () => { if (current) await doEject(); });
    },
    get loaded() { return intended; },
    get busy() { return pending > 0; },
    dispose() {
      disposed = true; stopSpin();
      for (const t of [...running]) t.cancel();
    },
  };
}
