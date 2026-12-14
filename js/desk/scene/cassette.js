// One realistic compact cassette per project (Task 5). Built at true size (1 unit = 1 m): 100 x 63 x 12 mm.
//
// ORIENTATION (Tasks 6-7): the Group origin is the cassette centre. +z = label face (shows to the camera on the shelf), +y = top edge with
// the write-protect tabs, the tape opening / head-access trapezoid is the bottom edge (-y). The deck insert should push it in bottom edge first.
//   createCassette(project, index, quality, {anisotropy}) -> THREE.Group
//   group.userData = { slug, index, tint, tapeProgress, labelMesh, label: {canvas, texture, redraw()}, pickable, reels }
//   reels = { left: {group, tape, hub}, right: {group, tape, hub} }   TASK 6: rotate `reels.left.group.rotation.z` / `reels.right...` (about the
//       cassette's own z axis) to spin a reel; the hub disc and the tape pack are children of that group and turn together. Packs differ in size
//       (tape is wound proportionally); both are inside the window, behind the glass. Do not scale them.
//   pickable = the shell Mesh (Task 7 raycast target); every mesh has userData.slug.
//   Shell materials are SHARED per tint (and geometries by all cassettes): never mutate them. Use `labelMesh.material` (per cassette) for
//   hover glow, or clone a material before changing it.
//   shellTint(slug) -> one of TINTS (deterministic from the slug); tapeProgress(slug) -> 0.2..0.8 (how much tape is on the right reel).
//
// FACE: shell slab with the window cut through and a raised bezel around it, a raised head-access trapezoid at the bottom edge with its holes,
// and a cream label with the window cut out of it. Translucent tints (glass: true) carry a baked greyscale map of the internals (reel flanges,
// rollers, screw bosses) so the plastic reads as see-through, without transmission (it would add a full extra scene pass per frame).
//
// DRAW CALLS: 10 meshes per cassette (shell, interior, glass, label, 2 x (tape + hub), screws, details).
import {
  Group, Mesh, ExtrudeGeometry, Shape, Path, ShapeGeometry, PlaneGeometry, CircleGeometry, CylinderGeometry, BoxGeometry, BufferGeometry, Float32BufferAttribute,
  MeshStandardMaterial, MeshPhysicalMaterial, CanvasTexture, SRGBColorSpace, RepeatWrapping, DoubleSide, Matrix4,
} from 'three';
import { rng } from './textures.js';
import { LABEL_W, LABEL_H, drawLabel } from './label.js';

export const CASSETTE = { w: 0.1, h: 0.063, d: 0.012 };
const FRONT = CASSETTE.d / 2;
const WIN = { w: 0.058, h: 0.018, y: -0.0035 };
const RIM = 0.0015; // bezel width around the window
const REEL_X = 0.0215, HUB_R = 0.0062, PACK_MAX = 0.0155;
const LABEL_MM = { w: 0.088, top: 0.0305 };
const SCREWS = [[-0.0462, 0.0286], [0.0462, 0.0286], [-0.0462, -0.0286], [0.0462, -0.0286], [0, -0.0272]];

// Real-world shell colours. `glass` = translucent plastic (gets the baked internals map + a glossier coat).
export const TINTS = [
  { name: 'smoked black', color: 0x30333a, roughness: 0.34, glass: true },
  { name: 'clear', color: 0x8a959a, roughness: 0.22, glass: true },
  { name: 'cream', color: 0x93896d, roughness: 0.55 },
  { name: 'translucent red', color: 0xb02832, roughness: 0.28, glass: true },
  { name: 'translucent blue', color: 0x2f5aa8, roughness: 0.28, glass: true },
  { name: 'translucent green', color: 0x2f8458, roughness: 0.28, glass: true },
  { name: 'amber', color: 0xc07a1e, roughness: 0.3, glass: true },
  { name: 'white', color: 0x6d6b66, roughness: 0.5 },
];

export function hashSlug(slug) { // FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const shellTint = (slug) => TINTS[(hashSlug(String(slug)) >>> 17) % TINTS.length];
export const tapeProgress = (slug) => 0.2 + 0.6 * (((hashSlug(String(slug)) >>> 9) % 1000) / 999);

export function mergeGeos(list) {
  const pos = [], nor = [], uv = [];
  for (const g of list) {
    const n = g.index ? g.toNonIndexed() : g;
    pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); uv.push(...n.attributes.uv.array);
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return out;
}
const placed = (g, x, y, z, rx = 0, rz = 0) => {
  const m = new Matrix4().makeTranslation(x, y, z);
  if (rx) m.multiply(new Matrix4().makeRotationX(rx));
  if (rz) m.multiply(new Matrix4().makeRotationZ(rz));
  return g.applyMatrix4(m);
};

function roundedRect(path, w, h, r, cx = 0, cy = 0) {
  const x = cx - w / 2, y = cy - h / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y);
  return path;
}

function hubTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#6f6b63'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
  g.fillStyle = '#121316'; g.beginPath(); g.arc(64, 64, 34, 0, 7); g.fill();
  g.fillStyle = '#6f6b63'; // six inward teeth
  for (let i = 0; i < 6; i++) { g.save(); g.translate(64, 64); g.rotate((i * Math.PI) / 3); g.fillRect(-5, -36, 10, 17); g.restore(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
// Subtle roughness wear: faint thin scratches, denser scuffs near the edges. (Roughness multiplies the material value, so keep it light.)
function wearTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const g = c.getContext('2d'), r = rng(31);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 256, 160);
  for (let i = 0; i < 90; i++) {
    const edge = r() < 0.6;
    const x = edge ? (r() < 0.5 ? r() * 24 : 232 + r() * 24) : r() * 256, y = edge ? r() * 160 : r() * 160;
    const v = 200 + r() * 40; g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 0.6 + r();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 26, y + (r() - 0.5) * 8); g.stroke();
  }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(1, 1); return t; // UVs are metres; scaled below
}
// Baked internals seen through translucent plastic (greyscale, multiplies the tint). Mapped over the front face: u = (x+0.05)/0.1, v = (y+0.0315)/0.063.
function internalsTexture() {
  const W = 256, H = 160, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = (x) => ((x + 0.05) / 0.1) * W, Y = (y) => (1 - (y + 0.0315) / 0.063) * H, R = (m) => (m / 0.1) * W;
  g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, W, 5); g.fillRect(0, H - 5, W, 5); g.fillRect(0, 0, 5, H); g.fillRect(W - 5, 0, 5, H); // thicker edge walls
  g.fillStyle = '#c4c4c4'; // reel flanges
  for (const x of [-REEL_X, REEL_X]) { g.beginPath(); g.arc(X(x), Y(WIN.y), R(0.0245), 0, 7); g.fill(); }
  g.fillStyle = '#a8a8a8'; // guide rollers + posts
  for (const x of [-0.0345, 0.0345, -0.0105, 0.0105]) { g.beginPath(); g.arc(X(x), Y(-0.0262), R(0.0032), 0, 7); g.fill(); }
  g.fillStyle = '#9a9a9a'; // screw bosses
  for (const [x, y] of SCREWS) { g.beginPath(); g.arc(X(x), Y(y), R(0.0042), 0, 7); g.fill(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  t.repeat.set(1 / 0.1, 1 / 0.063); t.offset.set(0.5, 0.5); // uv = (x + 0.05) / 0.1, (y + 0.0315) / 0.063
  return t;
}

let shared = null;
function resources(high) {
  if (shared && shared.high === high) return shared;
  disposeCassetteResources();
  const s = { high };
  const bev = 0.0009;
  // Shell slab with the window cut through and bevelled edges; the bezel and the raised head-access trapezoid are merged into it.
  const shape = roundedRect(new Shape(), CASSETTE.w - 2 * bev, CASSETTE.h - 2 * bev, 0.003);
  shape.holes.push(roundedRect(new Path(), WIN.w, WIN.h, 0.003, 0, WIN.y));
  const slab = new ExtrudeGeometry(shape, { depth: CASSETTE.d - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 6 });
  slab.translate(0, 0, -(CASSETTE.d - 2 * bev) / 2);
  const bezelShape = roundedRect(new Shape(), WIN.w + 2 * RIM, WIN.h + 2 * RIM, 0.0035, 0, WIN.y);
  bezelShape.holes.push(roundedRect(new Path(), WIN.w, WIN.h, 0.003, 0, WIN.y));
  const bezel = new ExtrudeGeometry(bezelShape, { depth: 0.0006, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, FRONT - 0.0001);
  const trap = new Shape();
  trap.moveTo(-0.036, -0.0303); trap.lineTo(0.036, -0.0303); trap.lineTo(0.0295, -0.0205); trap.lineTo(-0.0295, -0.0205); trap.closePath();
  const trapezoid = new ExtrudeGeometry(trap, { depth: 0.0007, bevelEnabled: false }).translate(0, 0, FRONT - 0.0001);
  s.shell = mergeGeos([slab, bezel, trapezoid]);

  s.interior = placed(new PlaneGeometry(WIN.w + 0.01, WIN.h + 0.01), 0, WIN.y, -0.0045);
  s.glass = placed(new PlaneGeometry(WIN.w + 0.002, WIN.h + 0.002), 0, WIN.y, FRONT - 0.0007);

  // Label paper with the window (and its bezel) cut out; UVs normalised to 0..1 over the paper.
  const lh = LABEL_MM.w * LABEL_H / LABEL_W, lb = LABEL_MM.top - lh;
  const lshape = new Shape(); lshape.moveTo(-LABEL_MM.w / 2, lb); lshape.lineTo(LABEL_MM.w / 2, lb); lshape.lineTo(LABEL_MM.w / 2, LABEL_MM.top); lshape.lineTo(-LABEL_MM.w / 2, LABEL_MM.top); lshape.closePath();
  lshape.holes.push(roundedRect(new Path(), WIN.w + 2 * RIM + 0.0004, WIN.h + 2 * RIM + 0.0004, 0.0035, 0, WIN.y));
  const label = new ShapeGeometry(lshape, 6);
  const lp = label.attributes.position, lu = label.attributes.uv;
  for (let i = 0; i < lp.count; i++) lu.setXY(i, (lp.getX(i) + LABEL_MM.w / 2) / LABEL_MM.w, (lp.getY(i) - lb) / lh);
  s.label = label.translate(0, 0, FRONT + 0.00025);

  s.tape = new CylinderGeometry(1, 1, 0.003, 40).rotateX(Math.PI / 2); // unit radius, thickness along z; scaled (r, r, 1) per reel
  s.hub = new CircleGeometry(HUB_R, 28);
  s.screws = mergeGeos(SCREWS.map(([x, y]) => placed(new CylinderGeometry(0.0022, 0.0022, 0.0008, 14).rotateX(Math.PI / 2), x, y, FRONT)));
  const dark = [];
  for (const [x, y] of SCREWS) {
    dark.push(placed(new BoxGeometry(0.0036, 0.00055, 0.0003), x, y, FRONT + 0.0004));
    dark.push(placed(new BoxGeometry(0.0036, 0.00055, 0.0003), x, y, FRONT + 0.0004, 0, Math.PI / 2));
  }
  for (const x of [-0.0385, 0.0385]) dark.push(placed(new BoxGeometry(0.0065, 0.0016, 0.0036), x, CASSETTE.h / 2 - 0.0004, 0)); // write-protect tabs
  const zt = FRONT + 0.0008; // on the trapezoid: two round alignment holes, three head-access openings
  for (const x of [-0.0295, 0.0295]) dark.push(placed(new CircleGeometry(0.0017, 14), x, -0.0262, zt));
  for (const x of [-0.0105, 0.0105]) dark.push(placed(new PlaneGeometry(0.0052, 0.0052), x, -0.0262, zt));
  dark.push(placed(new PlaneGeometry(0.0075, 0.0052), 0, -0.0262, zt));
  s.dark = mergeGeos(dark);

  s.hubMat = new MeshStandardMaterial({ map: hubTexture(), roughness: 0.6 });
  s.tapeMat = new MeshStandardMaterial({ color: 0x3b2417, roughness: 0.4, metalness: 0.1 });
  s.interiorMat = new MeshStandardMaterial({ color: 0x0e0f12, roughness: 0.8, side: DoubleSide });
  s.screwMat = new MeshStandardMaterial({ color: 0x8a8d93, roughness: 0.4, metalness: 0.8 });
  s.darkMat = new MeshStandardMaterial({ color: 0x07080a, roughness: 0.6 });
  s.glassMat = new MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.1, depthWrite: false });
  s.wear = wearTexture(); s.wear.repeat.set(10, 15.873); // UVs are in metres: one tile per cassette face
  s.internals = internalsTexture();
  s.shellMats = new Map();
  shared = s;
  return s;
}

function shellMaterial(s, tint) {
  let m = s.shellMats.get(tint.name);
  if (!m) {
    const opts = { color: tint.color, roughness: tint.roughness, roughnessMap: s.wear, metalness: 0, map: tint.glass ? s.internals : null };
    if (s.high) {
      m = new MeshPhysicalMaterial({ ...opts, clearcoat: tint.glass ? 0.3 : 0.25, clearcoatRoughness: 0.32 });
    } else m = new MeshStandardMaterial(opts);
    s.shellMats.set(tint.name, m);
  }
  return m;
}

// Frees the shared geometries/materials/textures (called by scene teardown; the next createCassette rebuilds them).
export function disposeCassetteResources() {
  if (!shared) return;
  for (const v of Object.values(shared)) {
    if (v?.dispose) v.dispose();
    else if (v instanceof Map) for (const m of v.values()) m.dispose();
  }
  shared = null;
}

export function createCassette(project, index = 0, quality = 'high', { anisotropy = 1 } = {}) {
  const high = quality === 'high';
  const s = resources(high);
  const tint = shellTint(project.slug);
  const g = new Group(); g.name = `cassette:${project.slug}`;
  const mesh = (geo, mat, name, parent = g, shadow = false) => {
    const m = new Mesh(geo, mat); m.name = name; m.castShadow = shadow; m.receiveShadow = true; m.userData.slug = project.slug; parent.add(m); return m;
  };

  const shell = mesh(s.shell, shellMaterial(s, tint), 'shell', g, true);
  mesh(s.interior, s.interiorMat, 'interior');

  // Tape wound proportionally: the pack areas sum to a constant, so as one reel grows the other shrinks.
  const p = tapeProgress(project.slug), area = PACK_MAX ** 2 - HUB_R ** 2;
  const rL = Math.sqrt(HUB_R ** 2 + (1 - p) * area), rR = Math.sqrt(HUB_R ** 2 + p * area);
  const reels = {};
  for (const [side, x, r] of [['left', -REEL_X, rL], ['right', REEL_X, rR]]) {
    const rg = new Group(); rg.name = `reel:${side}`; rg.position.set(x, WIN.y, -0.0025); g.add(rg);
    const tape = mesh(s.tape, s.tapeMat, `tape:${side}`, rg);
    tape.scale.set(r, r, 1);
    const hub = mesh(s.hub, s.hubMat, `hub:${side}`, rg);
    hub.position.z = 0.0016;
    reels[side] = { group: rg, tape, hub };
  }
  mesh(s.glass, s.glassMat, 'window').renderOrder = 2;
  mesh(s.screws, s.screwMat, 'screws');
  mesh(s.dark, s.darkMat, 'details');

  // Label: per-cassette canvas texture. The painter can run again once the font has loaded (redraw()).
  const scale = high ? 4 : 3;
  const canvas = document.createElement('canvas'); canvas.width = LABEL_W * scale; canvas.height = LABEL_H * scale;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = anisotropy;
  const redraw = () => { drawLabel(canvas, project, { scale, seed: index + 1 }); texture.needsUpdate = true; };
  redraw();
  const labelMesh = mesh(s.label, new MeshStandardMaterial({ map: texture, color: 0x7a7872, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'label');

  g.userData = { slug: project.slug, index, tint: tint.name, tapeProgress: p, reels, labelMesh, pickable: shell, label: { canvas, texture, redraw } };
  return g;
}
