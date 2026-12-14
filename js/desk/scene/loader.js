// Insert / eject controller (Task 6): moves a cassette between its shelf slot and the deck, serialised.
//
//   createLoader(ctx, deck, {timeScale}) -> {insert(slug), eject(), loaded, busy, dispose()}
//   insert(slug)  resolves when the motion has finished. If another cassette is loaded it is ejected first. No-op for an unknown slug or the
//                 one already loaded. eject() resolves when the cassette is back at its exact home transform. Calls queue up (a promise chain),
//                 so calling them twice in quick succession can never corrupt state. `loaded` reports the INTENDED state (the slug of the last
//                 insert that was asked for, null after an eject), `busy` is true while anything is moving or queued.
//   Normal motion: ~1 s (flight.js): the door tilts out, the cassette lifts straight out of its slot, swings over and is lowered bottom edge first
//                 into the door's holder, the door closes carrying it in, reels spin up; ctx.rig.setDolly() eases 0 -> 1 on insert and back on eject (the dolly stays at 1 while loaded). Eject = the same
//                 timeline backwards.
//   ctx.motionScale (default 1) slows the motion for screenshots/debugging (e.g. 0.05); ctx is reachable as #scene.__deskCtx.
//   Reduced motion: no flight, no dolly: the cassette fades out of the shelf and into the deck (2 x 140 ms), the door stays shut, reels stay still.
import { Matrix4, Vector3, Quaternion } from 'three';
import { tween, linear } from './tween.js';
import { FLIGHT, flightPose, withSidestep } from './flight.js';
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
  // Deck-local start pose of a cassette in its slot, with the sidestep planned against the other cassettes' slots (see flight.js)
  const startFor = (slug) => {
    const others = [...ctx.shelf.homes.keys()].filter((k) => k !== slug).map(homeInDeck);
    return withSidestep(homeInDeck(slug), others);
  };

  // One flight: t runs 0 -> total (insert) or total -> 0 (eject, `reverse`).
  async function fly(c, start, reverse) {
    const pose = flightPose(0, start);
    await run({ from: reverse ? FLIGHT.total : 0, to: reverse ? 0 : FLIGHT.total, duration: FLIGHT.total, ease: linear, onUpdate: (t) => {
      flightPose(t, start, pose);
      c.position.copy(pose.position); c.quaternion.copy(pose.quaternion);
      deck.setDoor(pose.door);
      ctx.rig.setDolly(pose.dolly);
    } });
  }

  async function fade(c, mid) {
    const f = fadable(c);
    await run({ from: 1, to: 0, duration: FADE_S, ease: linear, onUpdate: (a) => f.set(a) });
    mid();
    await run({ from: 0, to: 1, duration: FADE_S, ease: linear, onUpdate: (a) => f.set(a) });
    f.restore();
  }
  // Reduced motion, one tape replaces another: ONE fade cycle (the old one out, both swapped, the new one in).
  async function fadeSwap(oldSlug, newSlug) {
    const oldC = ctx.shelf.cassettes.get(oldSlug), newC = ctx.shelf.cassettes.get(newSlug);
    const fo = fadable(oldC);
    current = newSlug;
    await run({ from: 1, to: 0, duration: FADE_S, ease: linear, onUpdate: (a) => fo.set(a) });
    deck.setLoaded(null); ctx.shelf.returnHome(oldSlug); fo.restore();
    deck.setLoaded(newC); deck.restNeedles();
    const fn = fadable(newC); fn.set(0);
    await run({ from: 0, to: 1, duration: FADE_S, ease: linear, onUpdate: (a) => fn.set(a) });
    fn.restore();
    ctx.invalidateShadows();
  }

  async function doInsert(slug) {
    const c = ctx.shelf.cassettes.get(slug);
    if (!c || disposed) return;
    current = slug;
    if (reducedMotion) {
      await fade(c, () => { deck.setLoaded(c); deck.restNeedles(); ctx.invalidateShadows(); });
    } else {
      deck.group.attach(c);                       // keeps its world pose; from here on it is animated in deck-local space
      await fly(c, startFor(slug), false);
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
      deck.pressEject(true);
      await fly(c, startFor(slug), true);
      deck.pressEject(false);
      if (disposed) return;
      deck.setDoor(0); ctx.rig.setDolly(0);
      ctx.shelf.returnHome(slug);                 // the exact home transform, not an approximation
    }
    current = null;
    ctx.invalidateShadows();
  }

  // Every queued job reconciles the deck with the LATEST intent when it starts, so superseded calls (insert a, insert b, insert a) become no-ops.
  async function reconcile() {
    const target = intended;
    if (current && current !== target) {
      if (reducedMotion && target && ctx.shelf.cassettes.has(target)) { await fadeSwap(current, target); return; }
      await doEject();
    }
    if (target && current !== target) await doInsert(target);
  }
  const enqueue = () => {
    pending++;
    const p = queue.then(() => (disposed ? undefined : reconcile())).finally(() => { pending--; });
    queue = p.catch(() => {});
    return p;
  };

  return {
    insert(slug) {
      if (disposed || !ctx.shelf.cassettes.has(slug)) return Promise.resolve();
      intended = slug;
      return enqueue();
    },
    eject() {
      if (disposed) return Promise.resolve();
      intended = null;
      return enqueue();
    },
    get loaded() { return intended; },
    get busy() { return pending > 0; },
    dispose() {
      disposed = true; stopSpin();
      for (const t of [...running]) t.cancel();
    },
  };
}
