// The room: plaster wall with a window onto a night city, a wooden desk, a shelf board, a desk lamp and a few props.
//
// WORLD UNITS (real-world metres; Tasks 5-6 must build at true size, 1 unit = 1 m):
//   +x right, +y up, +z towards the camera. The wall is the z = 0 plane. Desk top is y = 0.74.
//   The camera sits ~1.6 m from the wall; at 1280x800 that is ~1140 px per metre at the shelf (a 100 mm cassette face ~114 px; ~55 px on a 390 px phone).
//   anchors.shelf : Group on the shelf board, origin at the centre of the board's top face.
//                   Usable run 0.58 m wide (local x -0.29..0.29), 0.12 m deep; the wall is at local z = -0.06.
//                   Five cassettes (0.100 x 0.063 x 0.012 m) stand face-out leaning on the wall with 0.02 m gaps (0.58 m, i.e. no spare room).
//                   Growth to 12: pitch 0.097 m (cassettes overlap 3 mm in plan or lean at slight angles) gives 6 per row; a second row sits on an upper board LAYOUT.shelf.rowPitch above.
//   anchors.deck  : Group on the desk surface at (LAYOUT.deck.x, 0.74, 0.18): the deck's footprint centre, tucked under the shelf (back edge ~0.095 m from the wall).
//                   A tape deck ~0.43 x 0.07 x 0.17 m fits (z 0.095..0.265); at 1280x800 its top sits at ~75-85% of the viewport height.
//   LAYOUT is exported so later tasks can read the numbers instead of copying them.
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, PlaneGeometry, ShapeGeometry, Shape, Path,
  MeshStandardMaterial, MeshBasicMaterial, SpotLight, PointLight, DirectionalLight, HemisphereLight, Color,
  RepeatWrapping, TorusGeometry, DoubleSide, BackSide,
} from 'three';
import { woodTextures, plasterTextures, cityGlowTexture } from './textures.js';

export const LAYOUT = {
  window: { x0: -0.95, x1: 0.2, y0: 1.18, y1: 2.1 },
  desk: { y: 0.74, depth: 1.5, halfWidth: 0.8 },
  shelf: { x0: -0.44, x1: 0.16, y: 1.0, depth: 0.12, thickness: 0.025, rowPitch: 0.1 },
  deck: { x: -0.14, z: 0.18 },
};

const box = (w, h, d, mat, { cast = true, receive = true } = {}) => {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
};

function buildWall() {
  const { x0, x1, y0, y1 } = LAYOUT.window;
  const shape = new Shape();
  shape.moveTo(-6, 0); shape.lineTo(6, 0); shape.lineTo(6, 4); shape.lineTo(-6, 4); shape.closePath();
  const hole = new Path();
  hole.moveTo(x0, y0); hole.lineTo(x0, y1); hole.lineTo(x1, y1); hole.lineTo(x1, y0); hole.closePath();
  shape.holes.push(hole);
  const tex = plasterTextures();
  for (const t of [tex.map, tex.roughnessMap]) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(0.8, 0.8); } // UVs are metres
  const mat = new MeshStandardMaterial({
    map: tex.map, roughnessMap: tex.roughnessMap, bumpMap: tex.bumpMap, bumpScale: 0.5, roughness: 1, metalness: 0,
  });
  const wall = new Mesh(new ShapeGeometry(shape), mat);
  // Casts and receives: the window light comes from behind it, so only the window opening lets light into the room.
  wall.castShadow = true; wall.receiveShadow = true;
  wall.name = 'wall';
  return wall;
}

function buildWindow() {
  const { x0, x1, y0, y1 } = LAYOUT.window;
  const g = new Group(); g.name = 'window';
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const frameMat = new MeshStandardMaterial({ color: 0x14171e, roughness: 0.55, metalness: 0.2 });
  const t = 0.04, depth = 0.04; // shallow frame: a deep one would shade the steep window light away
  const bar = (bw, bh, x, y) => { const m = box(bw, bh, depth, frameMat); m.position.set(x, y, -depth / 2 + 0.02); g.add(m); };
  bar(w + t * 2, t, cx, y1 + t / 2); bar(w + t * 2, t, cx, y0 - t / 2);
  bar(t, h, x0 - t / 2, cy); bar(t, h, x1 + t / 2, cy);
  bar(0.025, h, cx - w * 0.17, cy); bar(0.025, h, cx + w * 0.17, cy); // mullions
  bar(w, 0.025, cx, cy + h * 0.12);
  const sill = box(w + 0.16, 0.03, 0.1, frameMat); sill.position.set(cx, y0 - 0.015, 0.03); g.add(sill);
  // The city: a big emissive plane well behind the wall so the directional light can pass.
  const tex = cityGlowTexture();
  const city = new Mesh(new PlaneGeometry(w * 3.5, h * 3.5), new MeshBasicMaterial({ map: tex }));
  city.material.color.setScalar(1.25); // >1 so the brightest lights feed the bloom
  city.position.set(cx, cy + 0.25, -3.2);
  city.name = 'city';
  g.add(city);
  const glass = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: 0x5f86c8, transparent: true, opacity: 0.045, depthWrite: false }));
  glass.position.set(cx, cy, -0.02); g.add(glass);
  return g;
}

function buildDesk() {
  const g = new Group(); g.name = 'desk';
  const { y, depth, halfWidth } = LAYOUT.desk;
  const wood = woodTextures({ seed: 7 });
  for (const t of [wood.map, wood.roughnessMap]) t.repeat.set(1, 1);
  const mat = new MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, bumpMap: wood.bumpMap, bumpScale: 1.2, roughness: 1, metalness: 0 });
  const top = box(halfWidth * 2, 0.03, depth, mat);
  top.position.set(0, y - 0.015, depth / 2);
  g.add(top);
  const apron = box(halfWidth * 2 - 0.1, 0.07, 0.02, mat);
  apron.position.set(0, y - 0.065, depth - 0.06);
  g.add(apron);
  return g;
}

function buildShelf() {
  const g = new Group(); g.name = 'shelfBoard';
  const { x0, x1, y, depth, thickness } = LAYOUT.shelf;
  const wood = woodTextures({ seed: 11, w: 512, h: 128, base: [52, 33, 22] });
  const mat = new MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, bumpMap: wood.bumpMap, bumpScale: 1, roughness: 1 });
  const board = box(x1 - x0, thickness, depth, mat);
  board.position.set((x0 + x1) / 2, y - thickness / 2, depth / 2);
  g.add(board);
  const metal = new MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, metalness: 0.7 });
  for (const bx of [x0 + 0.08, x1 - 0.08]) {
    const v = box(0.015, 0.09, 0.006, metal); v.position.set(bx, y - thickness - 0.045, 0.003); g.add(v);
    const h = box(0.015, 0.006, depth - 0.015, metal); h.position.set(bx, y - thickness - 0.003, (depth - 0.015) / 2 + 0.006); g.add(h);
  }
  return g;
}

// A desk lamp at about 1:2 of the old model (base 14 cm, 43 cm tall post). Group origin is the middle of the base on the desk.
function buildLamp() {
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
    color: 0x16301f, roughness: 0.45, metalness: 0.5, side: DoubleSide,
  }));
  head.add(shade);
  const inner = new Mesh(new CylinderGeometry(0.048, 0.126, 0.158, 40, 1, true), new MeshBasicMaterial({ color: 0xffc58a, side: BackSide }));
  inner.material.color.multiplyScalar(0.9); head.add(inner);
  const bulb = new Mesh(new SphereGeometry(0.035, 24, 16), new MeshBasicMaterial({ color: 0xffd6a0 }));
  bulb.material.color.multiplyScalar(5); // HDR: blooms
  bulb.position.y = -0.045; head.add(bulb);
  g.scale.setScalar(0.5);
  return { group: g, head, bulb };
}

function buildProps() {
  const g = new Group(); g.name = 'props';
  const cover = new MeshStandardMaterial({ color: 0x232a3a, roughness: 0.7 });
  const pages = new MeshStandardMaterial({ color: 0xcfc6b2, roughness: 0.9 });
  const nb = box(0.15, 0.018, 0.21, cover); nb.position.set(-0.3, 0.009, 0.6); nb.rotation.y = 0.35; g.add(nb);
  const nbp = box(0.14, 0.012, 0.2, pages); nbp.position.set(-0.3, 0.009, 0.6); nbp.rotation.y = 0.35; g.add(nbp);
  const pen = new Mesh(new CylinderGeometry(0.0055, 0.0055, 0.14, 12), new MeshStandardMaterial({ color: 0x101114, roughness: 0.3, metalness: 0.6 }));
  pen.rotation.z = Math.PI / 2; pen.rotation.y = -0.4; pen.position.set(-0.12, 0.0065, 0.68); pen.castShadow = true; g.add(pen);
  const mugMat = new MeshStandardMaterial({ color: 0xb4afa4, roughness: 0.22, side: DoubleSide });
  const mug = new Mesh(new CylinderGeometry(0.043, 0.038, 0.095, 40, 1, true), mugMat);
  mug.position.set(-0.42, 0.0475, 0.42); mug.castShadow = mug.receiveShadow = true; g.add(mug);
  const bottom = new Mesh(new CylinderGeometry(0.038, 0.038, 0.01, 40), mugMat); bottom.position.set(-0.42, 0.005, 0.42); g.add(bottom);
  const coffee = new Mesh(new CylinderGeometry(0.041, 0.041, 0.004, 40), new MeshStandardMaterial({ color: 0x120a06, roughness: 0.1 }));
  coffee.position.set(-0.42, 0.082, 0.42); g.add(coffee);
  const handle = new Mesh(new TorusGeometry(0.026, 0.006, 10, 24, Math.PI), mugMat);
  handle.rotation.z = -Math.PI / 2; handle.position.set(-0.42 + 0.042, 0.05, 0.42); handle.castShadow = true; g.add(handle);
  return g;
}

export function buildRoom(ctx) {
  const { scene, q } = ctx;
  const root = new Group(); root.name = 'room';
  scene.add(root);

  root.add(buildWall());
  root.add(buildWindow());
  const desk = buildDesk(); root.add(desk);
  root.add(buildShelf());

  // The lamp stands just left of the frame (clear of the clock widget); only its warm pool shows on desktop.
  const lamp = buildLamp();
  lamp.group.position.set(-0.82, LAYOUT.desk.y, 0.3);
  root.add(lamp.group);

  const props = buildProps(); props.position.y = LAYOUT.desk.y; root.add(props);

  // Anchors for later tasks (see header).
  const shelf = new Group(); shelf.name = 'anchor:shelf';
  shelf.position.set((LAYOUT.shelf.x0 + LAYOUT.shelf.x1) / 2, LAYOUT.shelf.y, LAYOUT.shelf.depth / 2);
  root.add(shelf);
  const deck = new Group(); deck.name = 'anchor:deck';
  deck.position.set(LAYOUT.deck.x, LAYOUT.desk.y, LAYOUT.deck.z);
  root.add(deck);

  // ---- light ----
  // Warm desk-lamp spot from the lamp head (world position: base + 0.5 * head offset), aimed at the shelf and deck.
  const spot = new SpotLight(0xffb06a, 6, 0, 0.75, 0.9, 2);
  spot.position.set(-0.82 + 0.185, LAYOUT.desk.y + 0.495, 0.3);
  spot.target.position.set(-0.1, 0.9, 0.1);
  spot.castShadow = true;
  spot.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  spot.shadow.camera.near = 0.05; spot.shadow.camera.far = 3;
  spot.shadow.bias = -0.0003; spot.shadow.normalBias = 0.004; spot.shadow.radius = 6;
  root.add(spot, spot.target);

  // Cool light through the window. Steep (~76 deg), so the window shape with its mullion shadows lands on the desk and
  // the front of the deck zone (z ~0.2-0.35), inside the 1280x800 frame. The ceiling slab stops light entering over the wall top.
  const moon = new DirectionalLight(0x9ab6ff, 3.5);
  moon.target.position.set(-0.1, 0.74, 0.3);
  moon.position.set(-0.1 - 0.2 * 3.2, 0.74 + 3.2, 0.3 - 0.25 * 3.2);
  moon.castShadow = true;
  moon.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  Object.assign(moon.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 10 });
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.01; moon.shadow.radius = 9; moon.shadow.blurSamples = 16;
  root.add(moon, moon.target);
  const ceiling = box(6, 0.05, 3, new MeshStandardMaterial({ color: 0x0a0c12 })); // out of frame; shadow only matters
  ceiling.position.set(0, 3, 1.5);
  root.add(ceiling);

  // Cool spill from the window onto the upper wall and shelf (no shadows).
  const spill = new PointLight(0x4f78d0, 4, 0, 2);
  spill.position.set(-0.35, 1.5, 0.35);
  root.add(spill);

  const fill = new HemisphereLight(0x3558b0, 0x0a0a12, 0.55);
  root.add(fill);

  // Night image-based light, very faint.
  scene.environment = ctx.env;
  scene.environmentIntensity = 0.06;
  scene.background = new Color(0x04060c);

  return { root, desk, lamp, lights: { spot, moon, fill, spill }, anchors: { shelf, deck } };
}
