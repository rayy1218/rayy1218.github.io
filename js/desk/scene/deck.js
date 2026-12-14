// The tape deck on the desk (Task 6): a front-loading stereo cassette deck, built at true size (1 unit = 1 m), generic printed text, no brands.
//
// DECK-LOCAL FRAME (the group is attached to ctx.anchors.deck): origin = footprint centre on the desk surface, +y up, +z towards the camera.
//   body 0.43 x 0.085 x 0.17 (x +-0.215, y 0..0.085, z -0.085..0.085). Walnut cheeks on both sides, a brushed dark-anodised faceplate between them
//   (front at z = 0.085), a black lid, rubber feet. Left to right on the faceplate: power key + LED, the cassette door (hinged at its BOTTOM edge:
//   open it tilts ~29 degrees outward carrying the cassette holder), two backlit VU meters above six piano-key transport buttons, two knobs, headphone jack.
//
// API
//   DECK                      the numbers (size, door, holder, slot)
//   createDeck(quality) -> {
//     group,                  THREE.Group to add to ctx.anchors.deck
//     slotTransform,          Matrix4 (deck-local) of a LOADED cassette: identity rotation, centred behind the closed door
//     door, holder            the door Group (hinge at the bottom of the opening, tilts OUTWARD up to DECK.door.open = 0.5 rad) and DECK.holder, the
//                             cassette centre in DOOR-local space: the cassette rides in the door's holder and the closing door carries it into the well
//     pressEject(bool)        depresses the STOP/EJECT key (the loader does it during eject)
//     setDoor(angle),         0 = closed .. DECK.door.open = fully open (radians)
//     setLoaded(group|null),  parents the cassette to the deck at the slot pose (or forgets it for null); presses the PLAY key
//     loadedGroup,            getter, the cassette currently in the deck
//     update(dt, t),          advances the reel spin / VU needles while loaded; returns false (the render loop already draws every frame in
//                             normal motion). Call it from a persistent ctx.addUpdate; skip it for reduced motion.
//     spin, (setter 0..1)     reel speed factor (ramped by the caller)
//   }
// Only the power LED and the VU backlight are bright enough to bloom.
import {
  Group, Mesh, BoxGeometry, CylinderGeometry, PlaneGeometry, ExtrudeGeometry, Shape, Path, Matrix4, Vector3, Quaternion,
  MeshStandardMaterial, MeshPhysicalMaterial, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, LinearMipmapLinearFilter, DoubleSide, BackSide, AdditiveBlending, MathUtils,
} from 'three';
import { rng, woodTextures } from './textures.js';
import { CASSETTE } from './cassette.js';

const W = 0.43, H = 0.085, D = 0.17;
const CHEEK = 0.014, FOOT = 0.006;
const PW = W - 2 * CHEEK, PH = H - FOOT;          // faceplate 0.402 x 0.079, spans y FOOT..H
const FRONT = D / 2;                                // 0.085
const PLATE_T = 0.01;

export const DECK = {
  size: { w: W, h: H, d: D },
  plate: { w: PW, h: PH, y0: FOOT, front: FRONT },
  door: { x: -0.112, y0: 0.0085, w: 0.12, h: 0.072, open: 0.5, z: FRONT - 0.003 },
  holder: { y: 0.0375, z: -0.011 },                               // cassette centre in door-local space (door pivot = bottom edge of the opening)
  slot: { x: -0.112, y: 0.0085 + 0.0375, z: FRONT - 0.003 - 0.011 }, // loaded cassette centre in deck space = hinge + holder
  keys: { y: 0.0245, x0: -0.04, pitch: 0.0215 },
};

const clamp = MathUtils.clamp;

// ---------------------------------------------------------------- textures
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, { srgb = true, aniso = 8 } = {}) {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = aniso; t.minFilter = LinearMipmapLinearFilter;
  return t;
}

// Brushed metal: long horizontal hairlines on a base tone. Returns {map, rough}.
function brushedTextures(w, h, base, text) {
  const r = rng(77);
  const col = canvas(w, h), rou = canvas(w, h);
  const c = col.getContext('2d'), o = rou.getContext('2d');
  const grad = c.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, `rgb(${base[0] + 10},${base[1] + 10},${base[2] + 12})`); grad.addColorStop(1, `rgb(${base[0] - 6},${base[1] - 6},${base[2] - 4})`);
  c.fillStyle = grad; c.fillRect(0, 0, w, h);
  o.fillStyle = '#9a9a9a'; o.fillRect(0, 0, w, h);
  const lines = Math.round(h * 2.2);
  for (let i = 0; i < lines; i++) {
    const y = r() * h, x = r() * w * 0.6, len = w * (0.2 + r() * 0.6), v = r();
    c.strokeStyle = v > 0.5 ? `rgba(255,255,255,${0.025 + r() * 0.05})` : `rgba(0,0,0,${0.04 + r() * 0.07})`;
    c.lineWidth = 0.6 + r() * 0.9;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + len, y + (r() - 0.5) * 0.6); c.stroke();
    const g = 110 + Math.floor(r() * 90);
    o.strokeStyle = `rgba(${g},${g},${g},0.5)`; o.lineWidth = 0.8 + r();
    o.beginPath(); o.moveTo(x, y); o.lineTo(x + len, y); o.stroke();
  }
  if (text) text(c, w / PW, h / PH);
  return { map: tex(col), rough: tex(rou, { srgb: false }) };
}

// Printed faceplate text and marks. `ppm` = pixels per metre. Coordinates in deck-local metres.
function printFaceplate(c, ppm) {
  const X = (x) => (x + PW / 2) * ppm, Y = (y) => (H - y) * ppm;
  const ink = 'rgba(214,218,222,0.92)', dim = 'rgba(190,196,204,0.7)';
  const label = (s, x, y, px, { align = 'center', color = dim, weight = 600, spacing = 0.06 } = {}) => {
    c.font = `${weight} ${Math.round(px * ppm)}px Inter, "Helvetica Neue", Arial, sans-serif`;
    c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle';
    if ('letterSpacing' in c) c.letterSpacing = `${(spacing * px * ppm).toFixed(1)}px`;
    c.fillText(s, X(x), Y(y));
    if ('letterSpacing' in c) c.letterSpacing = '0px';
  };
  const line = (x0, y0, x1, y1, color = dim, wpx = 0.0004) => { c.strokeStyle = color; c.lineWidth = wpx * ppm; c.beginPath(); c.moveTo(X(x0), Y(y0)); c.lineTo(X(x1), Y(y1)); c.stroke(); };
  // door frame engraving
  const d = DECK.door;
  c.strokeStyle = 'rgba(0,0,0,0.55)'; c.lineWidth = 0.0007 * ppm;
  c.strokeRect(X(d.x - d.w / 2 - 0.003), Y(d.y0 + d.h + 0.003), (d.w + 0.006) * ppm, (d.h + 0.006) * ppm);
  // left margin
  label('POWER', -0.1865, 0.0135, 0.0032);
  // key captions
  const names = ['REC', 'REW', 'PLAY', 'FF', 'STOP/EJECT', 'PAUSE'];
  names.forEach((n, i) => label(n, DECK.keys.x0 + DECK.keys.pitch * i + 0.01025, 0.0395, n.length > 6 ? 0.0027 : 0.0033, { color: i === 0 ? 'rgba(235,110,100,0.9)' : dim }));
  line(DECK.keys.x0, 0.0435, DECK.keys.x0 + DECK.keys.pitch * 6 - 0.001, 0.0435, 'rgba(190,196,204,0.35)');
  // VU captions
  label('L', -0.0235, 0.0465, 0.0034, { color: ink }); label('R', 0.0365, 0.0465, 0.0034, { color: ink });
  // knobs: tick rings + captions
  for (const [kx, name] of [[0.13, 'LEVEL'], [0.175, 'BALANCE']]) {
    for (let i = 0; i <= 10; i++) {
      const a = (-135 + i * 27) * Math.PI / 180, r0 = 0.0145, r1 = i % 5 === 0 ? 0.0178 : 0.0165;
      line(kx + Math.sin(a) * r0, 0.061 + Math.cos(a) * r0, kx + Math.sin(a) * r1, 0.061 + Math.cos(a) * r1, dim, 0.00035);
    }
    label(name, kx, 0.0405, 0.0032);
  }
  // headphone jack + tape selector
  label('PHONES', 0.1225, 0.0345 - 0.0105 - 0.009, 0.0030);
  c.strokeStyle = dim; c.lineWidth = 0.0004 * ppm; c.beginPath(); c.arc(X(0.1225), Y(0.0225), 0.0072 * ppm, 0, 7); c.stroke();
  label('TYPE', 0.1665, 0.0265, 0.0030);
  label('I', 0.1555, 0.0185, 0.0030); label('II', 0.1665, 0.0185, 0.0030); label('IV', 0.1775, 0.0185, 0.0030);
  for (const sx of [0.1555, 0.1665, 0.1775]) { c.strokeStyle = dim; c.lineWidth = 0.0003 * ppm; c.strokeRect(X(sx - 0.0035), Y(0.0145), 0.007 * ppm, 0.0035 * ppm); }
  // model line
  line(0.105, 0.0095, 0.198, 0.0095, 'rgba(190,196,204,0.35)');
  label('STEREO CASSETTE DECK', 0.198, 0.0065, 0.0036, { align: 'right', color: ink, weight: 700, spacing: 0.1 });
  label('AUTO STOP', 0.105, 0.0065, 0.0027, { align: 'left', spacing: 0.1 });
}

function keyAtlas() {
  const S = 128, c = canvas(S * 6, S), g = c.getContext('2d');
  g.fillStyle = '#0d0e10'; g.fillRect(0, 0, S * 6, S);
  const glyph = (i, f) => { g.save(); g.translate(i * S + S / 2, S / 2); f(g); g.restore(); };
  const tri = (x, dir, s = 20) => { g.beginPath(); g.moveTo(x - dir * s * 0.6, -s); g.lineTo(x + dir * s * 0.8, 0); g.lineTo(x - dir * s * 0.6, s); g.closePath(); g.fill(); };
  g.fillStyle = '#e24a3f';
  glyph(0, () => { g.beginPath(); g.arc(0, 0, 22, 0, 7); g.fill(); });  // record
  g.fillStyle = '#c9cdd3';
  glyph(1, () => { tri(-12, -1, 17); tri(14, -1, 17); });             // rewind
  glyph(2, () => { tri(0, 1, 26); });                                   // play
  glyph(3, () => { tri(-14, 1, 17); tri(12, 1, 17); });                // fast forward
  glyph(4, () => { g.beginPath(); g.moveTo(0, -26); g.lineTo(24, 4); g.lineTo(-24, 4); g.closePath(); g.fill(); g.fillRect(-24, 12, 48, 12); }); // eject (stop)
  glyph(5, () => { g.fillRect(-20, -22, 14, 44); g.fillRect(6, -22, 14, 44); }); // pause
  return tex(c, { aniso: 4 });
}

function counterTexture() {
  const c = canvas(192, 64), g = c.getContext('2d');
  const draw = (n) => {
    g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, 192, 64);
    const digits = String(Math.floor(n) % 1000).padStart(3, '0');
    g.font = '700 50px "JetBrains Mono", ui-monospace, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) { // little drum wheels: pale digits on dark with a seam between
      g.fillStyle = '#e8e4d8'; g.fillText(digits[i], 32 + i * 64, 35);
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(i * 64, 0, 2, 64);
    }
    const sh = g.createLinearGradient(0, 0, 0, 64); sh.addColorStop(0, 'rgba(0,0,0,0.55)'); sh.addColorStop(0.35, 'rgba(0,0,0,0)'); sh.addColorStop(0.65, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = sh; g.fillRect(0, 0, 192, 64);
  };
  draw(0);
  const t = tex(c, { aniso: 4 });
  return { texture: t, draw: (n) => { draw(n); t.needsUpdate = true; } };
}

// Door glass: smoked, with a printed inner border and a soft diagonal glare (alpha carries the tint).
function glassTexture() {
  const w = 512, h = 220, c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = 'rgba(8,11,17,0.6)'; g.fillRect(0, 0, w, h);
  const glare = g.createLinearGradient(0, 0, w, h);
  glare.addColorStop(0.18, 'rgba(255,255,255,0)'); glare.addColorStop(0.3, 'rgba(210,225,255,0.16)'); glare.addColorStop(0.42, 'rgba(255,255,255,0)');
  glare.addColorStop(0.62, 'rgba(210,225,255,0.07)'); glare.addColorStop(0.7, 'rgba(255,255,255,0)');
  g.fillStyle = glare; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(205,210,220,0.55)'; g.lineWidth = 3; g.strokeRect(10, 10, w - 20, h - 20);
  g.fillStyle = 'rgba(205,210,220,0.5)'; g.font = '600 15px Inter, Arial, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.fillText('CASSETTE', w - 20, h - 18);
  return tex(c, { aniso: 4 });
}

// VU meter face: warm paper scale with a red zone and a tick arc; sits in front of an amber backlight.
function meterFace(label) {
  const w = 512, h = 288, c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#f3e3b6'; g.fillRect(0, 0, w, h);
  const grad = g.createRadialGradient(w / 2, h * 1.05, 20, w / 2, h * 1.05, h * 1.2);
  grad.addColorStop(0, 'rgba(255,248,215,0.9)'); grad.addColorStop(1, 'rgba(190,150,80,0.35)');
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 1.02, R = h * 0.92;
  const a0 = -0.82, a1 = 0.82;
  g.lineCap = 'butt';
  g.strokeStyle = '#2a2420'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, R, -Math.PI / 2 + a0, -Math.PI / 2 + 0.2); g.stroke();
  g.strokeStyle = '#c4382c'; g.lineWidth = 12; g.beginPath(); g.arc(cx, cy, R - 3, -Math.PI / 2 + 0.2, -Math.PI / 2 + a1); g.stroke();
  const marks = ['-20', '-10', '-5', '-3', '0', '+3'];
  g.fillStyle = '#2a2420'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 30px Inter, Arial, sans-serif';
  for (let i = 0; i <= 20; i++) {
    const a = a0 + ((a1 - a0) * i) / 20, major = i % 4 === 0;
    const r0 = R - (major ? 30 : 16), r1 = R + 4;
    g.strokeStyle = i >= 14 ? '#c4382c' : '#2a2420'; g.lineWidth = major ? 5 : 3;
    g.beginPath(); g.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); g.lineTo(cx + Math.sin(a) * r1, cy - Math.cos(a) * r1); g.stroke();
    if (major) { g.fillStyle = i >= 14 ? '#c4382c' : '#2a2420'; g.fillText(marks[i / 4], cx + Math.sin(a) * (r0 - 26), cy - Math.cos(a) * (r0 - 26)); }
  }
  g.fillStyle = '#2a2420'; g.font = '700 40px Inter, Arial, sans-serif'; g.fillText('VU', cx, h * 0.8);
  g.font = '600 26px Inter, Arial, sans-serif'; g.fillText(label, cx - R * 0.62, h * 0.8);
  return tex(c, { aniso: 4 });
}

function lidTexture() {
  const c = canvas(512, 512), g = c.getContext('2d'), r = rng(5);
  g.fillStyle = '#17181b'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(255,255,255,${0.01 + r() * 0.025})`; g.fillRect(r() * 512, r() * 512, 20 + r() * 80, 1); }
  g.fillStyle = '#050506';
  for (let row = 0; row < 2; row++) for (let i = 0; i < 18; i++) g.fillRect(40 + i * 25, 50 + row * 60, 14, 5);
  return tex(c, { aniso: 4 });
}

// ---------------------------------------------------------------- geometry helpers
function rectPath(P, x0, y0, x1, y1) { P.moveTo(x0, y0); P.lineTo(x0, y1); P.lineTo(x1, y1); P.lineTo(x1, y0); P.closePath(); return P; }

function faceplateGeometry() {
  const s = rectPath(new Shape(), -PW / 2, FOOT, PW / 2, H);
  const d = DECK.door;
  s.holes.push(rectPath(new Path(), d.x - d.w / 2, d.y0, d.x + d.w / 2, d.y0 + d.h));
  const g = new ExtrudeGeometry(s, { depth: PLATE_T, bevelEnabled: false });
  g.translate(0, 0, FRONT - PLATE_T);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + PW / 2) / PW, (p.getY(i) - FOOT) / PH);
  return g;
}

function doorFrameGeometry(w, h, t, b) {
  const s = rectPath(new Shape(), -w / 2, 0, w / 2, h);
  s.holes.push(rectPath(new Path(), -w / 2 + b, b, w / 2 - b, h - b));
  const g = new ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0004, bevelSegments: 1 });
  return g.translate(0, 0, -t / 2);
}

const bezelMat0 = () => new MeshStandardMaterial({ color: 0x08090b, roughness: 0.5, metalness: 0.5 });

// ---------------------------------------------------------------- the deck
export function createDeck(quality = 'high') {
  const high = quality === 'high';
  const group = new Group(); group.name = 'deck';
  const aniso = high ? 8 : 4;
  const std = (o) => (high ? new MeshPhysicalMaterial(o) : new MeshStandardMaterial(o));
  const add = (geo, mat, { cast = true, receive = true, name = '', parent = group } = {}) => {
    const m = new Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = receive; if (name) m.name = name; parent.add(m); return m;
  };

  // chassis, lid, cheeks, feet
  const bodyMat = new MeshStandardMaterial({ color: 0x0f1013, roughness: 0.6, metalness: 0.3 });
  // The chassis stops 0.03 m short of the bay's back wall, so the cassette bay is a real cavity (the lid and cheeks close the rest).
  const chassisFront = 0.03;
  add(new BoxGeometry(PW, H - FOOT, chassisFront + FRONT), bodyMat, { name: 'chassis' }).position.set(0, FOOT + (H - FOOT) / 2, (chassisFront - FRONT) / 2);
  const lidTex = lidTexture();
  const lid = add(new PlaneGeometry(PW - 0.004, D - PLATE_T - 0.004), new MeshStandardMaterial({ map: lidTex, roughness: 0.55, metalness: 0.45 }), { cast: false, name: 'lid' });
  lid.rotation.x = -Math.PI / 2; lid.position.set(0, H + 0.0004, -PLATE_T / 2);
  const wood = woodTextures({ seed: 23, w: 512, h: 128, base: [74, 44, 27] });
  const cheekMat = new MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, bumpMap: wood.bumpMap, bumpScale: 1, roughness: 0.8 });
  for (const sx of [-1, 1]) add(new BoxGeometry(CHEEK, H - FOOT, D), cheekMat, { name: 'cheek' }).position.set(sx * (W / 2 - CHEEK / 2), FOOT + (H - FOOT) / 2, 0);
  const footMat = new MeshStandardMaterial({ color: 0x060607, roughness: 0.9 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new CylinderGeometry(0.011, 0.012, FOOT, 14), footMat, { name: 'foot' }).position.set(sx * 0.17, FOOT / 2, sz * 0.06);

  // faceplate: brushed dark anodised aluminium with printed marks
  const px = high ? 2048 : 1280;
  const brushed = brushedTextures(px, Math.round(px * PH / PW), [44, 47, 53], (c, sx) => printFaceplate(c, sx));
  brushed.map.anisotropy = brushed.rough.anisotropy = aniso;
  const plateMat = std({ map: brushed.map, roughnessMap: brushed.rough, color: 0xffffff, roughness: 0.62, metalness: 0.55, ...(high ? { clearcoat: 0.15, clearcoatRoughness: 0.5 } : {}) });
  add(faceplateGeometry(), plateMat, { name: 'faceplate' });

  // bay behind the door: dark box, two spindles
  const bayMat = new MeshStandardMaterial({ color: 0x08090b, roughness: 0.85, side: BackSide }); // inside faces only: the cassette sits in the box
  const d = DECK.door;
  const bay = add(new BoxGeometry(d.w, d.h, 0.04), bayMat, { cast: false, name: 'bay' });
  bay.position.set(d.x, d.y0 + d.h / 2, FRONT - PLATE_T - 0.019);
  // Toothed (6-spline) spindles that reach the cassette hubs (cassette back face at z 0.065) and turn with the reels.
  const spindleMat = new MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.85 });
  const spindles = [];
  for (const sx of [-0.0215, 0.0215]) {
    const sg = new Group(); sg.position.set(d.x + sx, DECK.slot.y - 0.0035, 0.052); group.add(sg);
    add(new CylinderGeometry(0.0033, 0.0033, 0.026, 6).rotateX(Math.PI / 2), spindleMat, { cast: false, name: 'spindle', parent: sg });
    for (let i = 0; i < 6; i++) { // splines between the hex flats
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      const tooth = add(new BoxGeometry(0.0009, 0.0009, 0.0262), spindleMat, { cast: false, name: 'spline', parent: sg });
      tooth.position.set(Math.cos(a) * 0.0032, Math.sin(a) * 0.0032, 0); tooth.rotation.z = a;
    }
    spindles.push(sg);
  }
  // Head block, erase head, capstan and pinch roller along the floor of the well (the cassette's bottom edge sits just above).
  const chrome = new MeshStandardMaterial({ color: 0xb4b9c0, roughness: 0.25, metalness: 0.9 });
  const rubber = new MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.8 });
  const floorY = d.y0;
  const hb = add(new BoxGeometry(0.016, 0.0045, 0.007), chrome, { cast: false, name: 'head' }); hb.position.set(d.x, floorY + 0.00225, 0.066);
  const hgap = add(new BoxGeometry(0.0022, 0.0046, 0.0072), rubber, { cast: false, name: 'headGap' }); hgap.position.set(d.x, floorY + 0.00225, 0.066);
  const eh = add(new BoxGeometry(0.0085, 0.0035, 0.006), chrome, { cast: false, name: 'eraseHead' }); eh.position.set(d.x - 0.0235, floorY + 0.00175, 0.066);
  const cap = add(new CylinderGeometry(0.0015, 0.0015, 0.0055, 12), chrome, { cast: false, name: 'capstan' }); cap.position.set(d.x + 0.0215, floorY + 0.00275, 0.066);
  const pinch = add(new CylinderGeometry(0.0042, 0.0042, 0.0048, 20), rubber, { cast: false, name: 'pinchRoller' }); pinch.position.set(d.x + 0.0315, floorY + 0.0024, 0.066);
  const plate2 = add(new BoxGeometry(d.w - 0.004, 0.0012, 0.03), new MeshStandardMaterial({ color: 0x14161a, roughness: 0.5, metalness: 0.6 }), { cast: false, name: 'wellFloor' });
  plate2.position.set(d.x, floorY + 0.0006, 0.056);

  // door: pivot at the bottom edge of the opening
  const door = new Group(); door.name = 'door';
  door.position.set(d.x, d.y0, d.z);
  group.add(door);
  const frameMat = new MeshStandardMaterial({ color: 0x4a4f58, roughness: 0.38, metalness: 0.8 }); // lighter than the plate so the door edge separates from it
  add(doorFrameGeometry(d.w, d.h, 0.006, 0.0045), frameMat, { name: 'doorFrame', parent: door });
  const smoked = std({ map: glassTexture(), color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 3, ...(high ? { clearcoat: 1, clearcoatRoughness: 0.04 } : {}) });
  const glass = add(new PlaneGeometry(d.w - 0.009 + 0.001, d.h - 0.009 + 0.001), smoked, { cast: false, receive: false, name: 'doorWindow', parent: door });
  glass.position.set(0, d.h / 2, 0.0005); glass.renderOrder = 3;
  const latch = add(new BoxGeometry(0.014, 0.0035, 0.004), new MeshStandardMaterial({ color: 0x8e939b, roughness: 0.35, metalness: 0.85 }), { name: 'latch', parent: door });
  latch.position.set(0, d.h - 0.0017, 0.0025);
  // holder on the inner face: a ledge for the cassette's bottom edge and two side rails (door-local; the cassette rides here)
  for (const sx of [-1, 1]) { // two end tabs only: the middle is open so the heads, capstan and pinch roller stay visible
    const tab = add(new BoxGeometry(0.02, 0.0045, 0.016), frameMat, { name: 'holderLedge', parent: door });
    tab.position.set(sx * (CASSETTE.w / 2 - 0.008), DECK.holder.y - CASSETTE.h / 2 - 0.0025, DECK.holder.z - 0.001);
  }
  for (const sx of [-1, 1]) {
    const rail = add(new BoxGeometry(0.0025, 0.03, 0.016), frameMat, { name: 'holderRail', parent: door });
    rail.position.set(sx * (CASSETTE.w / 2 + 0.002), DECK.holder.y - CASSETTE.h / 2 + 0.0125, DECK.holder.z - 0.001);
  }
  // a faint glow strip at the top of the well (replaces a point light, which every lit fragment would pay for)
  const glowMat = new MeshBasicMaterial({ color: 0xffd9a8, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
  const glow = new Mesh(new PlaneGeometry(d.w - 0.012, d.h - 0.01), glowMat); glow.name = 'bayGlow'; glow.renderOrder = 2;
  glow.position.set(d.x, d.y0 + d.h / 2, DECK.slot.z + 0.0075); group.add(glow);
  const strip = new Mesh(new BoxGeometry(d.w - 0.016, 0.0016, 0.004), new MeshBasicMaterial({ color: 0xffe2b8 })); strip.name = 'bayStrip'; strip.visible = false;
  strip.position.set(d.x, d.y0 + d.h - 0.003, 0.07); group.add(strip);

  // piano-key transport buttons
  const atlas = keyAtlas();
  const keyFront = new MeshStandardMaterial({ map: atlas, roughness: 0.3, metalness: 0.1 });
  const keySide = new MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.28, metalness: 0.2 });
  const keys = [];
  const K = DECK.keys, kw = 0.0195, kh = 0.021, kd = 0.014;
  for (let i = 0; i < 6; i++) {
    const g = new BoxGeometry(kw, kh, kd);
    const uv = g.attributes.uv; // +z face = vertices 16..19: remap into atlas cell i
    for (let v = 16; v < 20; v++) uv.setX(v, (i + uv.getX(v)) / 6);
    g.clearGroups(); g.addGroup(0, 24, 1); g.addGroup(24, 6, 0); g.addGroup(30, 6, 1);
    const key = new Mesh(g, [keyFront, keySide]); key.name = `key:${i}`; key.castShadow = key.receiveShadow = true;
    key.position.set(K.x0 + K.pitch * i + 0.01025, K.y, FRONT - 0.0005 + kd / 2 - 0.004);
    key.userData.restZ = key.position.z;
    group.add(key); keys.push(key);
  }
  // power key (left margin), same cap material
  const pwr = add(new BoxGeometry(0.0195, 0.0125, kd), keySide, { name: 'powerKey' });
  pwr.position.set(-0.1865, 0.0255, FRONT - 0.0005 + kd / 2 - 0.004);

  // mechanical tape counter (left margin, between the LED and the power key)
  const counter = counterTexture();
  const cwin = add(new PlaneGeometry(0.0225, 0.0075), new MeshStandardMaterial({ map: counter.texture, roughness: 0.35 }), { cast: false, receive: false, name: 'counter' });
  cwin.position.set(-0.1865, 0.0395, FRONT + 0.0006);
  add(doorFrameGeometry(0.0245, 0.0095, 0.0015, 0.001), bezelMat0(), { cast: false, name: 'counterBezel' }).position.set(-0.1865, 0.0395 - 0.00475, FRONT + 0.0004);

  // VU meters
  const meterW = 0.054, meterH = 0.0286, meters = [];
  const bezelMat = bezelMat0();
  for (const [mx, name] of [[0, 'L'], [0.06, 'R']]) {
    const my = 0.0665;
    add(doorFrameGeometry(meterW + 0.004, meterH + 0.004, 0.002, 0.002), bezelMat, { cast: false, name: 'meterBezel' }).position.set(mx, my - (meterH + 0.004) / 2, FRONT + 0.0004);
    const face = new MeshStandardMaterial({
      color: 0x000000, emissive: 0xffd49a, emissiveMap: meterFace(name), emissiveIntensity: 1.05, roughness: 0.8,
    });
    face.emissiveMap.anisotropy = aniso;
    add(new PlaneGeometry(meterW, meterH), face, { cast: false, receive: false, name: 'meterFace' }).position.set(mx, my, FRONT + 0.0006);
    const pivot = new Group(); pivot.position.set(mx, my - meterH * 0.46, FRONT + 0.0012); group.add(pivot);
    const needle = new Mesh(new PlaneGeometry(0.00055, 0.0215), new MeshBasicMaterial({ color: 0x120c0a, side: DoubleSide }));
    needle.position.y = 0.0107; pivot.add(needle);
    const hubM = new Mesh(new CylinderGeometry(0.0015, 0.0015, 0.0006, 12).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: 0x120c0a }));
    pivot.add(hubM);
    const cover = new Mesh(new PlaneGeometry(meterW, meterH), new MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0, depthWrite: false }));
    cover.position.set(mx, my, FRONT + 0.0016); cover.renderOrder = 2; group.add(cover);
    pivot.rotation.z = 0.78; meters.push(pivot);
  }

  // knobs + headphone jack + tape-type switches
  const knobMat = new MeshStandardMaterial({ color: 0x777c84, roughness: 0.32, metalness: 0.75 });
  const capMat = new MeshStandardMaterial({ color: 0x15171a, roughness: 0.4, metalness: 0.6 });
  const mark = new MeshBasicMaterial({ color: 0xd8dce0 });
  for (const [kx, rot] of [[0.13, 0.5], [0.175, 0.0]]) {
    const kg = new Group(); kg.position.set(kx, 0.061, FRONT); kg.rotation.z = rot; group.add(kg);
    const body = add(new CylinderGeometry(0.0115, 0.0125, 0.013, 40).rotateX(Math.PI / 2), knobMat, { name: 'knob', parent: kg }); body.position.z = 0.0065;
    const cap = add(new CylinderGeometry(0.0085, 0.0085, 0.0016, 36).rotateX(Math.PI / 2), capMat, { name: 'knobCap', parent: kg }); cap.position.z = 0.0138;
    const tick = new Mesh(new BoxGeometry(0.0013, 0.0075, 0.0004), mark); tick.position.set(0, 0.0068, 0.0147); kg.add(tick);
  }
  const jack = add(new CylinderGeometry(0.0042, 0.0042, 0.003, 18).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: 0x050506, roughness: 0.5, metalness: 0.4 }), { name: 'jack' });
  jack.position.set(0.1225, 0.0225, FRONT + 0.0004);
  for (const sx of [0.1555, 0.1665, 0.1775]) {
    const sw = add(new BoxGeometry(0.006, 0.0032, 0.003), keySide, { name: 'typeSwitch' });
    sw.position.set(sx, 0.0145 + 0.0003, FRONT + 0.0015);
  }

  // power LED: HDR colour so it feeds the bloom pass
  const ledMat = new MeshBasicMaterial({ color: 0x3cff7e }); ledMat.color.multiplyScalar(2.6);
  const led = new Mesh(new CylinderGeometry(0.0021, 0.0021, 0.002, 16).rotateX(Math.PI / 2), ledMat);
  led.name = 'powerLed'; led.position.set(-0.1865, 0.0505, FRONT + 0.0008); group.add(led);
  const ledRing = new Mesh(new CylinderGeometry(0.0033, 0.0033, 0.0012, 18).rotateX(Math.PI / 2), bezelMat);
  ledRing.position.set(-0.1865, 0.0505, FRONT + 0.0003); group.add(ledRing);

  // ---- transforms and state
  const slotTransform = new Matrix4().makeTranslation(DECK.slot.x, DECK.slot.y, DECK.slot.z);
  let loadedGroup = null, spin = 0, needleT = 0;
  const reelAngle = { l: 0, r: 0 };
  const playKey = keys[2], ejectKey = keys[4];
  let counterV = 0, counterShown = 0;

  const api = {
    group, slotTransform, door, keys, meters,
    get loadedGroup() { return loadedGroup; },
    set spin(v) { spin = clamp(v, 0, 1); },
    get spin() { return spin; },
    setDoor(a) { door.rotation.x = clamp(a, 0, DECK.door.open); },
    setLoaded(c) {
      loadedGroup = c || null;
      if (c) {
        if (c.parent !== group) group.add(c);
        const p = new Vector3(), q = new Quaternion(), s = new Vector3();
        slotTransform.decompose(p, q, s);
        c.position.copy(p); c.quaternion.copy(q); c.scale.copy(s);
      }
      playKey.position.z = playKey.userData.restZ - (c ? 0.0035 : 0);
      glowMat.opacity = c ? 0.05 : 0; strip.visible = !!c;
      counterV = 0; if (counterShown !== 0) { counterShown = 0; counter.draw(0); }
      if (!c) { spin = 0; for (const m of meters) m.rotation.z = 0.78; }
    },
    // Advances reels + needles; no return value needed (the loop draws every frame in normal motion).
    update(dt, t) {
      if (!loadedGroup || spin <= 0) return false;
      const reels = loadedGroup.userData.reels;
      // Constant tape speed: a reel turns at omega = v / (pack radius), so the fuller reel is the slower one.
      if (reels) {
        const v = 0.03 * spin * dt;
        reelAngle.l += v / reels.left.tape.scale.x; reelAngle.r += v / reels.right.tape.scale.x;
        reels.left.group.rotation.z = spindles[0].rotation.z = reelAngle.l;
        reels.right.group.rotation.z = spindles[1].rotation.z = reelAngle.r;
      }
      counterV += dt * spin / 2; // about one digit every 2 s
      if (Math.floor(counterV) !== counterShown) { counterShown = Math.floor(counterV); counter.draw(counterShown); }
      needleT += dt * spin;
      const lv = 0.14 + 0.5 * (0.5 + 0.5 * Math.sin(needleT * 3.1) * Math.sin(needleT * 1.3 + 1)) ;
      const rv = 0.14 + 0.5 * (0.5 + 0.5 * Math.sin(needleT * 2.7 + 2) * Math.sin(needleT * 1.7));
      meters[0].rotation.z = 0.78 - 1.56 * lv; meters[1].rotation.z = 0.78 - 1.56 * rv;
      return false;
    },
    pressEject(on) { ejectKey.position.z = ejectKey.userData.restZ - (on ? 0.0035 : 0); },
    // Static VU pose for reduced motion while loaded.
    restNeedles(v = 0.35) { for (const m of meters) m.rotation.z = 0.78 - 1.56 * v; },
  };
  return api;
}
