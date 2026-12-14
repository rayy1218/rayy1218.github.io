import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const vendor = pathToFileURL(path.resolve('vendor/three') + '/').href;
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, next) {
  if (s === 'three') return { url: ${JSON.stringify(vendor)} + 'three.module.js', shortCircuit: true };
  if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(vendor)} + 'addons/' + s.slice(13), shortCircuit: true };
  return next(s, c);
}`));
const { Group, Vector3, Quaternion, Euler, Mesh, BoxGeometry, MeshPhysicalMaterial } = await import('three');
const { createLoader } = await import('../../js/desk/scene/loader.js');

// A fake scene: real Groups for the shelf/deck hierarchy, a timer-driven addUpdate, and stub deck/rig.
function fake({ reducedMotion = false } = {}) {
  const root = new Group();
  const shelfAnchor = new Group(); shelfAnchor.position.set(-0.14, 1.0, 0.06); root.add(shelfAnchor);
  const deckAnchor = new Group(); deckAnchor.position.set(-0.14, 0.74, 0.18); root.add(deckAnchor);
  const shelfGroup = new Group(); shelfAnchor.add(shelfGroup);
  const deckGroup = new Group(); deckAnchor.add(deckGroup);
  const cassettes = new Map(), homes = new Map();
  ['a', 'b', 'c'].forEach((slug, i) => {
    const g = new Group(); g.userData = { slug };
    const home = { position: new Vector3(-0.2 + i * 0.12, 0.032, -0.03), quaternion: new Quaternion().setFromEuler(new Euler(-0.1, 0.02 * i, 0, 'YXZ')) };
    g.position.copy(home.position); g.quaternion.copy(home.quaternion);
    shelfGroup.add(g); cassettes.set(slug, g); homes.set(slug, home);
  });
  const updates = new Set(); let timer = null, dolly = 0, loadedGroup = null, spin = 0;
  const tick = () => { for (const f of [...updates]) f(0.016, performance.now() / 1000); if (updates.size) timer = setTimeout(tick, 4); else timer = null; };
  const ctx = {
    reducedMotion, scene: root,
    addUpdate(fn) { updates.add(fn); if (!timer) timer = setTimeout(tick, 4); return () => updates.delete(fn); },
    invalidateShadows() {},
    rig: { setDolly(v) { dolly = v; }, get dolly() { return dolly; } },
    shelf: { cassettes, homes, group: shelfGroup, returnHome(slug) { const c = cassettes.get(slug), h = homes.get(slug); shelfGroup.attach(c); c.position.copy(h.position); c.quaternion.copy(h.quaternion); } },
  };
  const deck = {
    group: deckGroup, door: { rotation: { x: 0 } }, set spin(v) { spin = v; }, get spin() { return spin; },
    setDoor() {}, update() {}, restNeedles() {}, pressEject() {},
    get loadedGroup() { return loadedGroup; },
    setLoaded(c) { loadedGroup = c || null; if (c) { deckGroup.add(c); c.position.set(-0.112, 0.0455, 0.062); c.quaternion.identity(); } },
  };
  return { ctx, deck, cassettes, homes, shelfGroup, deckGroup, dispose: () => { clearTimeout(timer); updates.clear(); } };
}
const atHome = (f, slug) => {
  const c = f.cassettes.get(slug), h = f.homes.get(slug);
  return c.parent === f.shelfGroup && c.position.distanceTo(h.position) < 1e-9 && c.quaternion.angleTo(h.quaternion) < 1e-6;
};

test('loader: insert then eject returns the cassette to its exact home', async () => {
  const f = fake(); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  await l.insert('a');
  assert.equal(l.loaded, 'a'); assert.equal(f.deck.loadedGroup, f.cassettes.get('a')); assert.equal(f.ctx.rig.dolly, 1);
  const w = new Vector3(); f.cassettes.get('a').getWorldPosition(w);
  assert.ok(Math.abs(w.x - (-0.14 - 0.112)) < 1e-6 && Math.abs(w.z - (0.18 + 0.062)) < 1e-6);
  await l.eject();
  assert.equal(l.loaded, null); assert.equal(f.deck.loadedGroup, null); assert.ok(atHome(f, 'a')); assert.equal(f.ctx.rig.dolly, 0);
  l.dispose(); f.dispose();
});

test('loader: a burst of calls in quick succession ends consistent', async () => {
  const f = fake(); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  const ps = [l.insert('a'), l.insert('b'), l.eject(), l.insert('a'), l.insert('c')];
  assert.equal(l.loaded, 'c'); assert.equal(l.busy, true);
  await Promise.all(ps);
  assert.equal(l.busy, false); assert.equal(f.deck.loadedGroup, f.cassettes.get('c'));
  assert.ok(atHome(f, 'a') && atHome(f, 'b'), 'cassettes that are not loaded must be home');
  await Promise.all([l.eject(), l.eject()]);
  assert.ok(atHome(f, 'a') && atHome(f, 'b') && atHome(f, 'c'));
  await l.eject(); await l.insert('nope');                       // no-ops
  assert.equal(l.loaded, null);
  l.dispose(); f.dispose();
});

test('loader: inserting the one already loaded is a no-op, a different one ejects first', async () => {
  const f = fake(); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  await l.insert('a'); await l.insert('a');
  assert.equal(f.deck.loadedGroup, f.cassettes.get('a'));
  await l.insert('b');
  assert.equal(f.deck.loadedGroup, f.cassettes.get('b')); assert.ok(atHome(f, 'a'));
  l.dispose(); f.dispose();
});

test('loader: superseded calls are no-ops (insert a, insert b, insert a only plays one insert)', async () => {
  const f = fake(); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  const t0 = performance.now();
  await Promise.all([l.insert('a'), l.insert('b'), l.insert('a')]);
  assert.equal(f.deck.loadedGroup, f.cassettes.get('a')); assert.ok(atHome(f, 'b'));
  assert.ok(performance.now() - t0 < 1000 / 25 * 1.8 + 150, 'only one flight should have played');
  l.dispose(); f.dispose();
});

test('loader: reduced-motion swap of one tape for another is ONE fade cycle', async () => {
  const f = fake({ reducedMotion: true }); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  await l.insert('a');
  const t0 = performance.now();
  await l.insert('b');
  const ms = performance.now() - t0;
  assert.ok(ms < 300 / 25 + 60, `swap took ${ms} ms`);
  assert.equal(f.deck.loadedGroup, f.cassettes.get('b')); assert.ok(atHome(f, 'a'));
  l.dispose(); f.dispose();
});

test('loader: reduced motion swaps with a fade (2 x 140 ms), no dolly', async () => {
  const f = fake({ reducedMotion: true }); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  const t0 = performance.now();
  await l.insert('b');
  const ms = performance.now() - t0;
  assert.ok(ms < 300 / 25 + 60, `fade took ${ms} ms`);   // scaled 25x, plus timer slack
  assert.equal(f.deck.loadedGroup, f.cassettes.get('b')); assert.equal(f.ctx.rig.dolly, 0);
  await l.eject(); assert.ok(atHome(f, 'b'));
  // fading must not leave cloned materials behind
  l.dispose(); f.dispose();
});

test('loader: reduced-motion fade uses clones and leaves the shared materials untouched', async () => {
  const f = fake({ reducedMotion: true }); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  const shared = new MeshPhysicalMaterial({ opacity: 0.5, transparent: false });
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), shared); f.cassettes.get('a').add(mesh);
  await l.insert('a');
  assert.equal(mesh.material, shared, 'original material restored');
  assert.equal(shared.opacity, 0.5); assert.equal(shared.transparent, false);
  l.dispose(); f.dispose();
});

test('loader: dispose mid-flight resolves pending promises', async () => {
  const f = fake(); const l = createLoader(f.ctx, f.deck, { timeScale: 25 });
  const p = l.insert('a'); const q = l.insert('b');
  setTimeout(() => l.dispose(), 100);
  await Promise.all([p, q]);
  f.dispose();
});
