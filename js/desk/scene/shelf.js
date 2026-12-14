// Shelf layout + the cassettes standing on it (Task 5).
//
// API FOR TASKS 6-7
//   shelfSlots(n) -> [{x, y, z, rotY, tilt, row}]   pure. Local to ctx.anchors.shelf (origin: centre of the board's top face, +z towards camera,
//                                                   wall at z = -0.06). x,y,z is the cassette CENTRE; the cassette leans back by `tilt` rad about
//                                                   its bottom edge and is yawed by `rotY` (Euler order 'YXZ': rotation.set(-tilt, rotY, 0)).
//                                                   Index 0 = newest = leftmost of the bottom row (row 0). Up to 5: pitch 0.12 m (0.02 m gaps).
//                                                   6..12: 6 per row, pitch 0.096 m, odd cassettes staggered 0.014 m forward so they never interpenetrate;
//                                                   above 6 the shelf becomes two ranks on the SAME board (there is no room for an upper board under the
//                                                   window sill): row 0 = front rank, standing SHELF.frontRowZ off the wall; row 1 = back rank on a
//                                                   SHELF.riser (0.04 m) block against the wall, so its titles show above the front rank.
//   createShelf(projects) -> {group, slots: Vector3[]}   group = the riser block needed above 6 cassettes (empty Group otherwise).
//   populateShelf(ctx)    -> {group, slots, cassettes, homes, dispose}   builds everything and attaches it to ctx.anchors.shelf:
//       cassettes : Map<slug, THREE.Group>          each cassette Group has userData.slug, origin at the cassette centre,
//                                                   +z = label face, +y = top edge (write-protect tabs), bottom edge = tape opening.
//       homes     : Map<slug, {position: Vector3, quaternion: Quaternion}>   the resting transform in shelf-local space, so Task 6 can
//                                                   animate a cassette out of the shelf and Task 7 can put it back exactly (copy, don't mutate).
//       group     : ctx.shelf.group, the parent of every cassette while it is home. Moving a cassette out (e.g. to the deck): use
//                   anchors.deck.attach(cassette) (keeps the world pose); to put it back: ctx.shelf.group.attach(cassette), then copy
//                   homes.get(slug) position/quaternion onto it (or call ctx.shelf.returnHome(slug)).
//       pickables : Mesh[] one shell per cassette for the Task 7 raycast (mesh.userData.slug, parent.userData.slug).
//   Also exposed as scene.ctx.shelf = {cassettes, homes, slots} and scene.debug() -> {cassettes: [slug...]} (smoke tests).
import { Group, Mesh, BoxGeometry, MeshStandardMaterial, Vector3, Quaternion, Euler } from 'three';
import { LAYOUT } from './room.js';
import { disposeCassetteResources } from './cassette.js';
import { woodTextures, rng } from './textures.js';
import { createCassette, CASSETTE } from './cassette.js';

export const SHELF = {
  run: 0.58,                 // usable width (m)
  wallZ: -0.06,              // wall plane in shelf-local z
  pitchLoose: 0.12,          // <= 5 cassettes: 0.100 + 0.02 gap
  pitchDense: 0.096,         // 6 per row: cassettes overlap 4 mm in plan, staggered in depth
  stagger: 0.014,
  perRowLoose: 5,
  perRowDense: 6,
  riser: 0.04,               // back rank stands on a block this tall (two-rank layouts, n > 6)
  frontRowZ: 0.022,          // front rank stands this far off the wall (just clear of the back rank's lean)
  baseTilt: 0.1,             // rad (~5.7 degrees) lean against the wall
  boardThickness: LAYOUT.shelf.thickness,
};

export function shelfSlots(n) {
  n = Math.max(0, Math.floor(n));
  const dense = n > SHELF.perRowLoose;
  const perRow = dense ? SHELF.perRowDense : SHELF.perRowLoose;
  const pitch = dense ? SHELF.pitchDense : SHELF.pitchLoose;
  const { w, h, d } = CASSETTE;
  const slots = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow), col = i % perRow;
    const inRow = Math.min(perRow, n - row * perRow);
    const r = rng(1009 * (i + 1));
    const tilt = SHELF.baseTilt + (r() - 0.5) * 0.05;
    const rotY = (r() - 0.5) * 0.1;
    const x = (col - (inRow - 1) / 2) * pitch + (r() - 0.5) * 0.002;
    const y = (row === 1 ? SHELF.riser : 0) + (h / 2) * Math.cos(tilt) + (d / 2) * Math.sin(tilt);
    let z = SHELF.wallZ + (n > perRow && row === 0 ? SHELF.frontRowZ : 0) + (h / 2) * Math.sin(tilt) + (d / 2) * Math.cos(tilt) + Math.abs(Math.sin(rotY)) * (w / 2); // yawed corners must not enter the wall
    if (dense && col % 2 === 1) z += SHELF.stagger;
    slots.push({ x, y, z, rotY, tilt, row });
  }
  return slots;
}

export function slotTransform(s) {
  return {
    position: new Vector3(s.x, s.y, s.z),
    quaternion: new Quaternion().setFromEuler(new Euler(-s.tilt, s.rotY, 0, 'YXZ')),
  };
}

export function createShelf(projects) {
  const slots = shelfSlots(projects.length);
  const group = new Group(); group.name = 'shelfExtras';
  if (slots.some((s) => s.row === 1)) {
    const wood = woodTextures({ seed: 13, w: 512, h: 128, base: [44, 28, 19] });
    const mat = new MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, bumpMap: wood.bumpMap, bumpScale: 1, roughness: 1 });
    const riser = new Mesh(new BoxGeometry(SHELF.run, SHELF.riser, 0.024), mat);
    riser.position.set(0, SHELF.riser / 2, SHELF.wallZ + 0.012);
    riser.castShadow = riser.receiveShadow = true;
    group.add(riser);
  }
  return { group, slots: slots.map((s) => new Vector3(s.x, s.y, s.z)), layout: slots };
}

export function populateShelf(ctx) {
  const { projects, q, anchors } = ctx;
  const shelf = createShelf(projects);
  const group = new Group(); group.name = 'shelfContents';
  group.add(shelf.group);
  const slots = shelf.layout;
  const cassettes = new Map(), homes = new Map();
  const anisotropy = Math.min(q.high ? 8 : 4, ctx.renderer?.capabilities?.getMaxAnisotropy?.() ?? 1);
  const pickables = [];
  projects.forEach((p, i) => {
    const c = createCassette(p, i, q.quality, { anisotropy });
    const home = slotTransform(slots[i]);
    c.position.copy(home.position); c.quaternion.copy(home.quaternion);
    group.add(c);
    cassettes.set(p.slug, c); homes.set(p.slug, home);
    pickables.push(c.userData.pickable);
  });
  anchors.shelf.add(group);
  return {
    group, slots: shelf.slots, cassettes, homes, pickables,
    returnHome(slug) {
      const c = cassettes.get(slug), h = homes.get(slug);
      if (!c || !h) return;
      group.attach(c); c.position.copy(h.position); c.quaternion.copy(h.quaternion);
    },
    dispose() { group.removeFromParent(); disposeCassetteResources(); },
  };
}
