// The room: plaster wall with a window onto a night city, a wooden desk, a shelf board, a desk lamp and a few props.
// Everything is positioned in metres. +x right, +y up, +z towards the camera. The wall is the z = 0 plane.
//
// Extension points for later tasks (see ctx.anchors in index.js):
//   anchors.shelf : Group on top of the shelf board, centred, origin on the board surface. Task 5 puts cassettes here.
//   anchors.deck  : Group on the desk surface in front of the shelf, centred. Task 6 builds the tape deck here.
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, PlaneGeometry, ShapeGeometry, Shape, Path,
  MeshStandardMaterial, MeshBasicMaterial, SpotLight, PointLight, DirectionalLight, HemisphereLight, Color, RepeatWrapping,
  TorusGeometry,
} from 'three';
import { woodTextures, plasterTextures, cityGlowTexture } from './textures.js';

export const LAYOUT = {
  wallY: [0, 6],
  window: { x0: -2.1, x1: 0.3, y0: 1.95, y1: 3.2 },
  desk: { y: 0.9, depth: 3.4, halfWidth: 3.6 },
  shelf: { x0: -1.4, x1: 0.85, y: 1.4, depth: 0.3 },
  deck: { x: 0.0, z: 1.0 },
};

const box = (w, h, d, mat, { cast = true, receive = true } = {}) => {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
};

function buildWall(ctx) {
  const { x0, x1, y0, y1 } = LAYOUT.window;
  const shape = new Shape();
  shape.moveTo(-9, 0); shape.lineTo(9, 0); shape.lineTo(9, 6); shape.lineTo(-9, 6); shape.closePath();
  const hole = new Path();
  hole.moveTo(x0, y0); hole.lineTo(x0, y1); hole.lineTo(x1, y1); hole.lineTo(x1, y0); hole.closePath();
  shape.holes.push(hole);
  const tex = plasterTextures();
  for (const t of [tex.map, tex.roughnessMap, tex.bumpMap]) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(0.32, 0.32); }
  const mat = new MeshStandardMaterial({
    map: tex.map, roughnessMap: tex.roughnessMap, bumpMap: tex.bumpMap, bumpScale: 0.6, roughness: 1, metalness: 0,
  });
  const wall = new Mesh(new ShapeGeometry(shape), mat);
  wall.receiveShadow = true; // never casts: the window light has to pass through it
  wall.name = 'wall';
  return wall;
}

function buildWindow(ctx) {
  const { x0, x1, y0, y1 } = LAYOUT.window;
  const g = new Group(); g.name = 'window';
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const frameMat = new MeshStandardMaterial({ color: 0x101319, roughness: 0.55, metalness: 0.2 });
  const t = 0.05, depth = 0.1;
  const bar = (bw, bh, x, y) => { const m = box(bw, bh, depth, frameMat); m.position.set(x, y, -depth / 2 + 0.02); g.add(m); };
  bar(w + t * 2, t, cx, y1 + t / 2); bar(w + t * 2, t, cx, y0 - t / 2);
  bar(t, h, x0 - t / 2, cy); bar(t, h, x1 + t / 2, cy);
  bar(0.03, h, cx - w * 0.17, cy); bar(0.03, h, cx + w * 0.17, cy); // mullions
  bar(w, 0.03, cx, cy + h * 0.12);
  // sill
  const sill = box(w + 0.3, 0.04, 0.2, frameMat); sill.position.set(cx, y0 - 0.02, 0.07); g.add(sill);
  // The city: a big emissive plane well behind the wall so the directional light can pass.
  const tex = cityGlowTexture();
  const city = new Mesh(new PlaneGeometry(w * 3.2, h * 3.2), new MeshBasicMaterial({ map: tex, toneMapped: true }));
  city.material.color.setScalar(1.25); // >1 so the brightest lights feed the bloom
  city.position.set(cx, cy + 0.3, -3.2);
  city.name = 'city';
  g.add(city);
  // Faint cold glass sheen
  const glass = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: 0x5f86c8, transparent: true, opacity: 0.045, depthWrite: false }));
  glass.position.set(cx, cy, -0.02); g.add(glass);
  return g;
}

function buildDesk() {
  const g = new Group(); g.name = 'desk';
  const { y, depth, halfWidth } = LAYOUT.desk;
  const wood = woodTextures({ seed: 7 });
  for (const t of [wood.map, wood.roughnessMap, wood.bumpMap]) t.repeat.set(2.4, 1.0);
  const mat = new MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, bumpMap: wood.bumpMap, bumpScale: 1.2, roughness: 1, metalness: 0 });
  const top = box(halfWidth * 2, 0.06, depth, mat);
  top.position.set(0, y - 0.03, depth / 2);
  g.add(top);
  const apron = box(halfWidth * 2 - 0.4, 0.12, 0.04, mat);
  apron.position.set(0, y - 0.12, depth - 0.2);
  g.add(apron);
  return g;
}

function buildShelf() {
  const g = new Group(); g.name = 'shelfBoard';
  const { x0, x1, y, depth } = LAYOUT.shelf;
  const wood = woodTextures({ seed: 11, w: 512, h: 128, base: [52, 33, 22] });
  for (const t of [wood.map, wood.roughnessMap, wood.bumpMap]) t.repeat.set(1, 1);
  const mat = new MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, bumpMap: wood.bumpMap, bumpScale: 1, roughness: 1 });
  const board = box(x1 - x0, 0.04, depth, mat);
  board.position.set((x0 + x1) / 2, y - 0.02, depth / 2);
  g.add(board);
  const metal = new MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, metalness: 0.7 });
  for (const bx of [x0 + 0.2, x1 - 0.2]) {
    const v = box(0.025, 0.16, 0.012, metal); v.position.set(bx, y - 0.12, 0.006); g.add(v);
    const h = box(0.025, 0.012, depth - 0.03, metal); h.position.set(bx, y - 0.046, (depth - 0.03) / 2 + 0.012); g.add(h);
  }
  return g;
}

function buildLamp(ctx) {
  const g = new Group(); g.name = 'lamp';
  const metal = new MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.35, metalness: 0.85 });
  const brass = new MeshStandardMaterial({ color: 0x8c6a3a, roughness: 0.3, metalness: 0.9 });
  const base = new Mesh(new CylinderGeometry(0.11, 0.13, 0.035, 40), metal);
  base.position.y = 0.0175; base.castShadow = base.receiveShadow = true; g.add(base);
  const post = new Mesh(new CylinderGeometry(0.011, 0.011, 0.86, 12), brass);
  post.position.set(0, 0.45, 0); post.castShadow = true; g.add(post);
  const arm = new Mesh(new CylinderGeometry(0.009, 0.009, 0.383, 12), brass);
  arm.position.set(0.18, 0.915, 0); arm.rotation.z = -1.22; arm.castShadow = true; g.add(arm);
  const head = new Group(); head.position.set(0.37, 0.99, 0); head.rotation.z = 0.7; g.add(head);
  const shade = new Mesh(new CylinderGeometry(0.05, 0.13, 0.16, 40, 1, true), new MeshStandardMaterial({
    color: 0x16301f, roughness: 0.45, metalness: 0.5, side: 2,
  }));
  shade.castShadow = false; head.add(shade);
  const inner = new Mesh(new CylinderGeometry(0.048, 0.126, 0.158, 40, 1, true), new MeshBasicMaterial({ color: 0xffc58a, side: 1 }));
  inner.material.color.multiplyScalar(0.9); head.add(inner);
  const bulb = new Mesh(new SphereGeometry(0.035, 24, 16), new MeshBasicMaterial({ color: 0xffd6a0 }));
  bulb.material.color.multiplyScalar(5); // HDR: blooms
  bulb.position.y = -0.045; head.add(bulb);
  return { group: g, head, bulb };
}

function buildProps() {
  const g = new Group(); g.name = 'props';
  // A closed notebook and a pen
  const cover = new MeshStandardMaterial({ color: 0x232a3a, roughness: 0.7 });
  const pages = new MeshStandardMaterial({ color: 0xcfc6b2, roughness: 0.9 });
  const nb = box(0.2, 0.022, 0.28, cover); nb.position.set(-1.05, 0.011, 0.75); nb.rotation.y = 0.35; g.add(nb);
  const nbp = box(0.185, 0.016, 0.265, pages); nbp.position.set(-1.05, 0.011, 0.75); nbp.rotation.y = 0.35; g.add(nbp);
  const pen = new Mesh(new CylinderGeometry(0.0055, 0.0055, 0.14, 12), new MeshStandardMaterial({ color: 0x101114, roughness: 0.3, metalness: 0.6 }));
  pen.rotation.z = Math.PI / 2; pen.rotation.y = -0.4; pen.position.set(-0.8, 0.0065, 0.95); pen.castShadow = true; g.add(pen);
  // Mug, a little steam-free but with a dark coffee surface
  const mugMat = new MeshStandardMaterial({ color: 0xb4afa4, roughness: 0.22, metalness: 0.0 });
  const mug = new Mesh(new CylinderGeometry(0.043, 0.038, 0.095, 40, 1, true), mugMat);
  mug.material.side = 2; mug.position.set(0.5, 0.0475, 0.32); mug.castShadow = mug.receiveShadow = true; g.add(mug);
  const bottom = new Mesh(new CylinderGeometry(0.038, 0.038, 0.01, 40), mugMat); bottom.position.set(0.5, 0.005, 0.32); g.add(bottom);
  const coffee = new Mesh(new CylinderGeometry(0.041, 0.041, 0.004, 40), new MeshStandardMaterial({ color: 0x120a06, roughness: 0.1 }));
  coffee.position.set(0.5, 0.082, 0.32); g.add(coffee);
  const handle = new Mesh(new TorusGeometry(0.026, 0.006, 10, 24, Math.PI), mugMat);
  handle.rotation.z = -Math.PI / 2; handle.position.set(0.5 + 0.042, 0.05, 0.32); handle.castShadow = true; g.add(handle);
  return g;
}

export function buildRoom(ctx) {
  const { scene, q } = ctx;
  const root = new Group(); root.name = 'room';
  scene.add(root);

  root.add(buildWall(ctx));
  root.add(buildWindow(ctx));
  const desk = buildDesk(); root.add(desk);
  root.add(buildShelf());

  // Lamp stands at the left of the desk, mostly out of frame so only its glow and shade show.
  const lamp = buildLamp(ctx);
  lamp.group.position.set(-1.45, LAYOUT.desk.y, 0.85);
  root.add(lamp.group);

  const props = buildProps(); props.position.y = LAYOUT.desk.y; root.add(props);

  // Anchors for later tasks.
  const shelf = new Group(); shelf.name = 'anchor:shelf';
  shelf.position.set((LAYOUT.shelf.x0 + LAYOUT.shelf.x1) / 2, LAYOUT.shelf.y, LAYOUT.shelf.depth / 2);
  root.add(shelf);
  const deck = new Group(); deck.name = 'anchor:deck';
  deck.position.set(LAYOUT.deck.x, LAYOUT.desk.y, LAYOUT.deck.z);
  root.add(deck);

  // ---- light ----
  // Warm desk-lamp spot, aimed at the shelf and the deck area.
  const spot = new SpotLight(0xffb06a, 60, 0, 0.8, 0.9, 2);
  spot.position.set(-1.08, 1.9, 0.85);
  spot.target.position.set(-0.05, 1.15, 0.2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  spot.shadow.camera.near = 0.3; spot.shadow.camera.far = 6;
  spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.02; spot.shadow.radius = 9;
  root.add(spot, spot.target);

  // Cool light through the window.
  const moon = new DirectionalLight(0x5f8cff, 0.55);
  moon.position.set(-0.8, 3.0, -3.0);
  moon.target.position.set(0.1, 0.9, 1.2);
  moon.castShadow = true;
  moon.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  Object.assign(moon.shadow.camera, { left: -3, right: 3, top: 2.5, bottom: -2.5, near: 0.5, far: 10 });
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.02; moon.shadow.radius = 4;
  root.add(moon, moon.target);

  // Cool spill from the window onto the upper wall and shelf.
  const spill = new PointLight(0x4f78d0, 5, 0, 2);
  spill.position.set(-0.9, 2.5, 0.6);
  root.add(spill);

  const fill = new HemisphereLight(0x25396b, 0x0a0a12, 0.22);
  root.add(fill);

  // The window glow also faintly lights the room from behind-left; a cheap point light adds the wall wash.
  scene.environment = ctx.env;
  scene.environmentIntensity = 0.06;
  scene.background = new Color(0x04060c);

  return { root, desk, lamp, lights: { spot, moon, fill, spill }, anchors: { shelf, deck } };
}
