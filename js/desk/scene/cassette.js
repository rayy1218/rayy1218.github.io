// One realistic compact cassette per project (Task 5). Built at true size (1 unit = 1 m): 100 x 63 x 12 mm.
//
// ORIENTATION (Tasks 6-7): the Group origin is the cassette centre. +z = label face (shows to the camera on the shelf), +y = top edge with
// the write-protect tabs, the tape opening is the bottom edge (-y). The deck insert animation should push it in bottom-edge first.
//   createCassette(project, index, quality, {anisotropy}) -> THREE.Group, userData = {slug, index, tint, label: {redraw(), texture, canvas}, reels: {left, right}}
//   shellTint(slug) -> one of TINTS (deterministic from the slug); tapeProgress(slug) -> 0.2..0.8 (how much tape is on the right reel).
//
// DRAW CALLS: 9 meshes per cassette (shell, interior, window glass, label, 2 tape packs, hubs, screws, dark details). Geometries are shared by
// every cassette, shell materials by tint; only the label texture + material are per cassette. No transmission is used (it would add a full
// extra scene pass per frame): the translucent look is tinted clearcoat plastic over a dark interior, same on both quality tiers except the
// clearcoat layer, which is dropped on `low`.
import {
  Group, Mesh, ShapeGeometry, ExtrudeGeometry, Shape, Path, PlaneGeometry, CylinderGeometry, BoxGeometry, BufferGeometry, Float32BufferAttribute,
  MeshStandardMaterial, MeshPhysicalMaterial, CanvasTexture, SRGBColorSpace, RepeatWrapping, DoubleSide, Matrix4, Color,
} from 'three';
import { rng } from './textures.js';
import { LABEL_W, LABEL_H, drawLabel } from './label.js';

export const CASSETTE = { w: 0.1, h: 0.063, d: 0.012 };
const FRONT = CASSETTE.d / 2;
const WIN = { w: 0.058, h: 0.02, y: -0.011 };
const REEL_X = 0.0215, HUB_R = 0.0062, PACK_MAX = 0.0155;

// Real-world shell colours. `glass` = translucent plastics get a slightly clearer, glossier coat.
export const TINTS = [
  { name: 'smoked black', color: 0x1b1d22, roughness: 0.34 },
  { name: 'clear', color: 0x7f8a8e, roughness: 0.22, glass: true },
  { name: 'cream', color: 0x93896d, roughness: 0.55 },
  { name: 'translucent red', color: 0xa3222b, roughness: 0.28, glass: true },
  { name: 'translucent blue', color: 0x2a4f94, roughness: 0.28, glass: true },
  { name: 'translucent green', color: 0x2c7a52, roughness: 0.28, glass: true },
  { name: 'amber', color: 0xc07a1e, roughness: 0.3, glass: true },
  { name: 'white', color: 0x8a8880, roughness: 0.5 },
];

export function hashSlug(slug) { // FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const shellTint = (slug) => TINTS[(hashSlug(String(slug)) >>> 17) % TINTS.length];
export const tapeProgress = (slug) => 0.2 + 0.6 * (((hashSlug(String(slug)) >>> 9) % 1000) / 999);

function mergeGeos(list) {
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
  g.fillStyle = '#d9d6cc'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
  g.fillStyle = '#17181b'; g.beginPath(); g.arc(64, 64, 34, 0, 7); g.fill();
  g.fillStyle = '#d9d6cc'; // six inward teeth
  for (let i = 0; i < 6; i++) { g.save(); g.translate(64, 64); g.rotate((i * Math.PI) / 3); g.fillRect(-5, -36, 10, 17); g.restore(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
function wearTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = rng(31);
  g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 260; i++) { const v = 150 + r() * 105; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(r() * 128, r() * 128, 1 + r() * 14, 1 + r() * 3); }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(10, 16); return t;
}

let shared = null;
function resources(high) {
  if (shared && shared.high === high) return shared;
  const s = { high };
  // shell slab with the window cut through, bevelled edges
  const bev = 0.0009;
  const shape = roundedRect(new Shape(), CASSETTE.w - 2 * bev, CASSETTE.h - 2 * bev, 0.003);
  shape.holes.push(roundedRect(new Path(), WIN.w, WIN.h, 0.004, 0, WIN.y));
  const shell = new ExtrudeGeometry(shape, { depth: CASSETTE.d - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, curveSegments: 6 });
  shell.translate(0, 0, -(CASSETTE.d - 2 * bev) / 2);
  s.shell = shell;
  s.interior = placed(new PlaneGeometry(WIN.w + 0.01, WIN.h + 0.01), 0, WIN.y, -0.0045);
  s.glass = placed(new PlaneGeometry(WIN.w + 0.002, WIN.h + 0.002), 0, WIN.y, FRONT - 0.0007);
  s.label = placed(new PlaneGeometry(0.088, 0.088 * LABEL_H / LABEL_W), 0, 0.0305 - 0.044 * LABEL_H / LABEL_W * 1, FRONT + 0.00025);
  s.tape = new CylinderGeometry(1, 1, 0.003, 40).rotateX(Math.PI / 2); // unit radius, scaled per reel
  const hubs = [-REEL_X, REEL_X].map((x) => {
    const g = new CylinderGeometry(HUB_R, HUB_R, 0.0026, 24).rotateX(Math.PI / 2);
    return placed(g, x, WIN.y, -0.0019);
  });
  s.hubs = mergeGeos(hubs);
  const screwAt = [[-0.0462, 0.0286], [0.0462, 0.0286], [-0.0462, -0.0286], [0.0462, -0.0286], [0, -0.0272]];
  s.screws = mergeGeos(screwAt.map(([x, y]) => placed(new CylinderGeometry(0.0022, 0.0022, 0.0008, 14).rotateX(Math.PI / 2), x, y, FRONT)));
  const dark = [];
  for (const [x, y] of screwAt) {
    dark.push(placed(new BoxGeometry(0.0036, 0.00055, 0.0003), x, y, FRONT + 0.0004));
    dark.push(placed(new BoxGeometry(0.0036, 0.00055, 0.0003), x, y, FRONT + 0.0004, 0, Math.PI / 2));
  }
  for (const x of [-0.0385, 0.0385]) dark.push(placed(new BoxGeometry(0.0065, 0.0016, 0.0036), x, CASSETTE.h / 2 - 0.0004, 0)); // write-protect tabs
  s.dark = mergeGeos(dark);
  s.hubMat = new MeshStandardMaterial({ map: hubTexture(), roughness: 0.5 });
  s.tapeMat = new MeshStandardMaterial({ color: 0x3b2417, roughness: 0.35, metalness: 0.1 });
  s.interiorMat = new MeshStandardMaterial({ color: 0x0e0f12, roughness: 0.8, side: DoubleSide });
  s.screwMat = new MeshStandardMaterial({ color: 0x9a9da3, roughness: 0.35, metalness: 0.9 });
  s.darkMat = new MeshStandardMaterial({ color: 0x07080a, roughness: 0.6 });
  s.glassMat = high
    ? new MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.06, clearcoat: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    : new MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, roughness: 0.1, depthWrite: false });
  s.wear = wearTexture();
  s.shellMats = new Map();
  shared = s;
  return s;
}
function shellMaterial(s, tint) {
  let m = s.shellMats.get(tint.name);
  if (!m) {
    m = new MeshPhysicalMaterial({ color: tint.color, roughness: tint.roughness, roughnessMap: s.wear, metalness: 0 });
    if (s.high) { m.clearcoat = tint.glass ? 0.9 : 0.45; m.clearcoatRoughness = tint.glass ? 0.08 : 0.25; }
    s.shellMats.set(tint.name, m);
  }
  return m;
}

export function createCassette(project, index = 0, quality = 'high', { anisotropy = 1 } = {}) {
  const high = quality === 'high';
  const s = resources(high);
  const tint = shellTint(project.slug);
  const g = new Group(); g.name = `cassette:${project.slug}`;
  const mesh = (geo, mat, name, shadow = false) => { const m = new Mesh(geo, mat); m.name = name; m.castShadow = shadow; m.receiveShadow = true; g.add(m); return m; };

  mesh(s.shell, shellMaterial(s, tint), 'shell', true);
  mesh(s.interior, s.interiorMat, 'interior');

  // Tape wound proportionally: area on the two packs sums to a constant, so as one reel grows the other shrinks.
  const p = tapeProgress(project.slug), area = PACK_MAX ** 2 - HUB_R ** 2;
  const rL = Math.sqrt(HUB_R ** 2 + (1 - p) * area), rR = Math.sqrt(HUB_R ** 2 + p * area);
  const reels = {};
  for (const [side, x, r] of [['left', -REEL_X, rL], ['right', REEL_X, rR]]) {
    const m = mesh(s.tape, s.tapeMat, `tape:${side}`);
    m.scale.set(r, 1, r); m.position.set(x, WIN.y, -0.0025);
    reels[side] = m;
  }
  mesh(s.hubs, s.hubMat, 'hubs');
  mesh(s.glass, s.glassMat, 'window').renderOrder = 2;
  mesh(s.screws, s.screwMat, 'screws');
  mesh(s.dark, s.darkMat, 'details');

  // Label: per-cassette canvas texture. The painter can run again once web fonts are in (redraw()).
  const scale = high ? 6 : 4;
  const canvas = document.createElement('canvas'); canvas.width = LABEL_W * scale; canvas.height = LABEL_H * scale;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = anisotropy;
  const redraw = () => { drawLabel(canvas, project, { scale, seed: index + 1 }); texture.needsUpdate = true; };
  redraw();
  const labelMesh = mesh(s.label, new MeshStandardMaterial({ map: texture, color: 0x8c8a84, roughness: 0.9, // paper albedo kept low: the lamp spot is strong
     metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'label');

  g.userData = { slug: project.slug, index, tint: tint.name, tapeProgress: p, reels, labelMesh, label: { canvas, texture, redraw } };
  return g;
}
