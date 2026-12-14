// Procedural canvas textures. No downloaded assets; everything is generated at boot from a seeded PRNG.
import { CanvasTexture, SRGBColorSpace, RepeatWrapping, LinearMipmapLinearFilter, LinearFilter } from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise on a w x h grid of lattice cells.
function makeNoise(seed, cellsX, cellsY) {
  const r = rng(seed);
  const g = new Float32Array(cellsX * cellsY);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const s = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * cellsX, y = v * cellsY;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = s(x - x0), fy = s(y - y0);
    const xa = ((x0 % cellsX) + cellsX) % cellsX, xb = (xa + 1) % cellsX;
    const ya = ((y0 % cellsY) + cellsY) % cellsY, yb = (ya + 1) % cellsY;
    const a = g[ya * cellsX + xa], b = g[ya * cellsX + xb];
    const c = g[yb * cellsX + xa], d = g[yb * cellsX + xb];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTexture(c, { srgb = true, repeat = null, anisotropy = 4 } = {}) {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = anisotropy;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  return t;
}

// Walnut-ish wood. Grain runs along x. Returns {map, roughnessMap, bumpMap}.
export function woodTextures({ seed = 7, w = 1024, h = 512, base = [58, 36, 24], tint = 1 } = {}) {
  const n1 = makeNoise(seed, 6, 48), n2 = makeNoise(seed + 1, 16, 128), n3 = makeNoise(seed + 2, 3, 6);
  const col = canvas(w, h), rou = canvas(w, h);
  const cc = col.getContext('2d'), rc = rou.getContext('2d');
  const ci = cc.createImageData(w, h), ri = rc.createImageData(w, h);
  const r = rng(seed + 9);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const warp = n3(u, v) * 0.08;
      const ring = n1(u, v + warp) * 0.6 + n2(u, v + warp) * 0.4;
      const fine = n2(u * 2 % 1, v * 0.5);
      let k = 0.55 + ring * 0.7 + (fine - 0.5) * 0.25;
      const pore = r() < 0.012 ? 0.55 : 1; // open pores
      k *= pore;
      const i = (y * w + x) * 4;
      ci.data[i] = Math.min(255, base[0] * k * tint);
      ci.data[i + 1] = Math.min(255, base[1] * k * tint);
      ci.data[i + 2] = Math.min(255, base[2] * k * tint);
      ci.data[i + 3] = 255;
      const rough = Math.min(1, 0.42 + ring * 0.3 + (pore < 1 ? 0.25 : 0) + r() * 0.04);
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = 255 * rough; // glTF-style: G channel is roughness
      ri.data[i + 3] = 255;
    }
  }
  cc.putImageData(ci, 0, 0);
  rc.putImageData(ri, 0, 0);
  const map = toTexture(col, { repeat: [1, 1] });
  const roughnessMap = toTexture(rou, { srgb: false, repeat: [1, 1] });
  return { map, roughnessMap, bumpMap: roughnessMap };
}

// Dark painted plaster wall: low-frequency mottling plus fine speckle.
export function plasterTextures({ seed = 21, size = 512, base = [20, 27, 40] } = {}) {
  const n1 = makeNoise(seed, 4, 4), n2 = makeNoise(seed + 1, 16, 16), n3 = makeNoise(seed + 2, 64, 64);
  const col = canvas(size, size), rou = canvas(size, size);
  const cc = col.getContext('2d'), rc = rou.getContext('2d');
  const ci = cc.createImageData(size, size), ri = rc.createImageData(size, size);
  const r = rng(seed + 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const k = 0.82 + n1(u, v) * 0.22 + (n2(u, v) - 0.5) * 0.12 + (n3(u, v) - 0.5) * 0.1 + (r() - 0.5) * 0.04;
    const i = (y * size + x) * 4;
    ci.data[i] = base[0] * k; ci.data[i + 1] = base[1] * k; ci.data[i + 2] = base[2] * k; ci.data[i + 3] = 255;
    const rough = 0.82 + (n3(u, v) - 0.5) * 0.2;
    ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = 255 * rough; ri.data[i + 3] = 255;
  }
  cc.putImageData(ci, 0, 0);
  rc.putImageData(ri, 0, 0);
  return {
    map: toTexture(col, { repeat: [3, 2] }),
    roughnessMap: toTexture(rou, { srgb: false, repeat: [3, 2] }),
    bumpMap: toTexture(rou, { srgb: false, repeat: [3, 2] }),
  };
}

// Night city seen through glass: soft skyline silhouettes (drawn small and upscaled so they are blurred
// without relying on canvas filters) plus warm/cool bokeh lights. No text, no ASCII.
export function cityGlowTexture({ seed = 5, w = 1024, h = 512 } = {}) {
  const r = rng(seed);
  const small = canvas(128, 64);
  const s = small.getContext('2d');
  const sky = s.createLinearGradient(0, 0, 0, 64);
  sky.addColorStop(0, '#04070f'); sky.addColorStop(0.55, '#0b1630'); sky.addColorStop(1, '#1d2c50');
  s.fillStyle = sky; s.fillRect(0, 0, 128, 64);
  for (let layer = 0; layer < 3; layer++) {
    const shade = [34, 24, 14][layer];
    s.fillStyle = `rgb(${shade * 0.6},${shade * 0.9},${shade * 1.8})`;
    let x = -4;
    while (x < 128) {
      const bw = 4 + r() * 9, bh = 10 + r() * (22 - layer * 4) + layer * -2;
      s.fillRect(x, 64 - bh - (2 - layer) * 3, bw, bh + 20);
      x += bw + r() * 2;
    }
  }
  // Window lights in the small buffer so they blur into the buildings.
  for (let i = 0; i < 260; i++) {
    const x = r() * 128, y = 30 + r() * 34;
    const warm = r() < 0.7;
    s.fillStyle = warm ? `rgba(255,${170 + r() * 50 | 0},${90 + r() * 40 | 0},${0.35 + r() * 0.5})` : `rgba(150,200,255,${0.3 + r() * 0.4})`;
    s.fillRect(x | 0, y | 0, 1, 1);
  }
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(small, 0, 0, w, h);
  // second blurred pass for haze
  g.globalAlpha = 0.6; g.drawImage(small, -14, -7, w + 28, h + 14); g.globalAlpha = 1;
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 38; i++) {
    const x = r() * w, y = h * (0.5 + r() * 0.45), rad = 6 + r() * 22;
    const pal = r();
    const rgb = pal < 0.6 ? '255,190,120' : pal < 0.75 ? '255,120,120' : '170,205,255';
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const a = 0.06 + r() * 0.2;
    gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(0.7, `rgba(${rgb},${a * 0.5})`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  g.globalCompositeOperation = 'source-over';
  return toTexture(c, { anisotropy: 1 });
}
