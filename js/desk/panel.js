// Right-hand panel (Task 7). Idle: a real Tokyo night photo, dimmed, with its bright areas redrawn as glowing coloured ASCII glyphs.
// Hover/focus: the project's title, date, summary, stack chips and demo/code links over the dimmed picture.
//
//   createPanel({root, imageUrl}) -> {showProject(p | null)}
//   - showProject(null) does not clear at once: the last project stays for HOLD_MS (1.5 s) so its links stay clickable, and for as long as the
//     pointer is over the panel. showProject(other) swaps immediately.
//   - The glyph grid is computed once per resize (pure toGlyphGrid in ascii.js); each glyph is a pre-rendered glow sprite, so the 15 fps
//     animation (decode-in, reshuffle, twinkle, light wave, scan sweep, sparks, pointer torch) only blits. Reduced motion: one static frame.
//     Paused when hidden / off-screen / a project is shown / behind the login.
//   - Container size comes from CSS (see css/desk-panel.css for the variables).
import { toGlyphGrid, nextGlyph } from './ascii.js';

export const HOLD_MS = 1500;
export const FPS = 15;
const SWEEP_S = 9, SWEEP_DUR = 2.4; // a scan band crosses the panel for 2.4 s every 9 s
const INTRO_SCRAMBLE = 0.6;      // seconds each glyph scrambles before it settles, after login
const POINTER_R = 70;            // css px around the pointer that light up
const DEFAULT_IMAGE = '/assets/desk/tokyo-night.jpg';
const RAMP = ' .+xX08S#@'; // dense characters at the bright end, like the reference
const REBUILD_MS = 150;
const LIVE_MS = 300;
const MONO = '"JetBrains Mono", ui-monospace, "DejaVu Sans Mono", monospace';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

// Pure: sampled RGBA (cols*rows*4) -> luminance 0..1 per cell. Only the brightest part of the picture gets glyphs: `lum` is remapped so the
// threshold (a percentile of the picture itself) becomes 0 and the brightest pixel 1.
export function glyphLuminance(rgba, cols, rows, keep = 0.34, gamma = 0.7) {
  const n = cols * rows, raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) / 255 * 0.75 + (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255 * 0.25; // value-weighted: saturated reds/cyans glow too
  const sorted = Float32Array.from(raw).sort();
  const thr = sorted[Math.min(n - 1, Math.floor(n * (1 - keep)))] ?? 1;
  const top = sorted[n - 1] || 1;
  const span = Math.max(1e-3, top - thr);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = raw[i] > thr ? Math.min(1, Math.pow((raw[i] - thr) / span, gamma)) : 0; // gamma lifts the lit cells into the dense end of the ramp
  return lum;
}

// Only http(s) links (or same-origin paths) from projects.json become anchors.
function safeHref(h) {
  if (typeof h !== 'string' || !h) return null;
  try { const u = new URL(h, location.href); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}

export function createPanel({ root, imageUrl } = {}) {
  if (!root) return { showProject() {} };
  const url = imageUrl || DEFAULT_IMAGE;
  const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  root.textContent = '';
  root.setAttribute('aria-label', 'Project details');
  root.tabIndex = -1;
  const coarse = !!window.matchMedia?.('(pointer: coarse)').matches;
  const canvas = el('canvas', 'panel-tokyo');
  canvas.setAttribute('aria-hidden', 'true');
  const hint = el('p', 'panel-hint', coarse ? 'tap a cassette' : 'pick a cassette');
  hint.setAttribute('aria-hidden', 'true');
  const view = el('div', 'panel-project');
  view.hidden = true;
  const live = el('p', 'panel-live'); // screen readers: only "<title>, <Month Year>", debounced; the summary is aria-describedby on the cassette button
  live.setAttribute('aria-live', 'polite');
  live.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;';
  root.append(canvas, hint, view, live);
  root.dataset.view = 'idle';

  // ----- project view -------------------------------------------------------------------------------------------------------------------
  let shown = null, wanted = null, pointerOver = false, focusIn = false, timer = 0, liveTimer = 0;
  const held = () => pointerOver || focusIn;

  function renderProject(p) {
    view.textContent = '';
    view.append(el('h2', 'panel-title', p.title));
    if (p.dateLabel) view.append(el('p', 'panel-date', p.dateLabel));
    if (p.summary) view.append(el('p', 'panel-summary', p.summary));
    if (p.stack?.length) {
      const ul = el('ul', 'panel-chips');
      for (const s of p.stack) ul.append(el('li', null, s));
      view.append(ul);
    }
    const links = [['Demo', p.demo], ['Code', p.code]].filter(([, href]) => safeHref(href));
    if (links.length) {
      const d = el('div', 'panel-links');
      for (const [label, href] of links) {
        const a = el('a', 'panel-link', label);
        a.href = safeHref(href); a.target = '_blank'; a.rel = 'noopener noreferrer';
        d.append(a);
      }
      view.append(d);
    }
  }

  function apply(p) {
    clearTimeout(timer); timer = 0;
    if (p === shown) return;
    if (view.contains(document.activeElement)) root.focus({ preventScroll: true }); // the focused link is about to vanish
    shown = p;
    if (p) { renderProject(p); root.dataset.slug = p.slug; } else { view.textContent = ''; delete root.dataset.slug; }
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { live.textContent = p ? [p.title, p.dateLabel].filter(Boolean).join(', ') : ''; }, LIVE_MS);
    view.hidden = !p;
    view.scrollTop = 0; // a new project always starts at its title
    hint.hidden = !!p;
    root.dataset.view = p ? 'project' : 'idle';
    syncLoop();
  }

  function arm() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; if (!wanted && !held()) apply(null); }, HOLD_MS);
  }

  root.addEventListener('pointerenter', () => { pointerOver = true; clearTimeout(timer); timer = 0; });
  root.addEventListener('pointerleave', () => { pointerOver = false; if (!wanted && shown && !held()) arm(); });
  // Keyboard users tabbing through the links keep the project too.
  root.addEventListener('focusin', () => { focusIn = true; clearTimeout(timer); timer = 0; });
  root.addEventListener('focusout', () => { focusIn = false; if (!wanted && shown && !held()) arm(); });

  // ----- ASCII canvas -------------------------------------------------------------------------------------------------------------------
  // Every frame: the dimmed photo, a blurred colour wash under the lit areas, then one pre-rendered glowing glyph sprite per lit cell.
  // Motion (none under reduced motion): the glyphs decode in after login, keep reshuffling within their density band, twinkle on their own
  // rhythm, a slow light wave crosses the city, a scan band sweeps down every SWEEP_S, stray sparks flare in the dark, and the pointer
  // brightens and scrambles the glyphs around it and reveals faint ones in the dark parts of the photo.
  const img = new Image();
  let imgReady = false;
  let L = null; // built layers + cells, see build()
  let w = 0, h = 0, dpr = 1, raf = 0, last = 0, visible = true, started = false;
  let introT0 = -1, pointer = null;
  const sparks = [];

  const cover = (g, cw, ch) => { // draw img like object-fit: cover, biased to the upper-middle of a tall photo
    const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
    g.drawImage(img, (cw - dw) / 2, (ch - dh) * 0.35, dw, dh);
  };
  const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; return c; };

  function build() {
    const r = root.getBoundingClientRect();
    const cssW = Math.round(r.width), cssH = Math.round(r.height);
    if (!cssW || !cssH || !imgReady) return false;
    dpr = Math.min(coarse ? 1.5 : 2, window.devicePixelRatio || 1);
    w = Math.round(cssW * dpr); h = Math.round(cssH * dpr);
    canvas.width = w; canvas.height = h;

    // dimmed photo + vignette
    const base = mk(w, h), bg = base.getContext('2d');
    cover(bg, w, h);
    bg.fillStyle = 'rgba(4, 8, 24, 0.5)'; bg.fillRect(0, 0, w, h);
    const vg = bg.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(2,4,12,0.6)');
    bg.fillStyle = vg; bg.fillRect(0, 0, w, h);

    // glyph grid, sampled once per resize
    const font = cssW < 300 || cssH < 260 ? 11 : 13;
    const cols = Math.max(8, Math.floor(cssW / (font * 0.6))), rows = Math.max(4, Math.floor(cssH / (font * 1.18)));
    const probe = mk(cols, rows), pg = probe.getContext('2d', { willReadFrequently: true });
    cover(pg, cols, rows);
    const px = pg.getImageData(0, 0, cols, rows).data;
    const lum = glyphLuminance(px, cols, rows);
    const grid = toGlyphGrid(lum, cols, rows, RAMP);
    const gx = cssW / cols, gy = cssH / rows;

    // local colour per cell, pushed brighter and more saturated so it reads as light
    const col = new Uint8ClampedArray(cols * rows * 3);
    for (let i = 0; i < cols * rows; i++) {
      const R = px[i * 4], G = px[i * 4 + 1], B = px[i * 4 + 2];
      const grey = (R + G + B) / 3, k = 255 / Math.max(R, G, B, 1);
      for (const [j, v] of [[0, R], [1, G], [2, B]]) col[i * 3 + j] = Math.round((grey + (v - grey) * 1.9) * k * 0.9);
    }

    // glow sprites: one strip of every ramp glyph per colour bucket (4 levels per channel), built lazily
    const pad = Math.ceil(font * 0.75);
    const sw = Math.ceil((gx + 2 * pad) * dpr), sh = Math.ceil((gy + 2 * pad) * dpr);
    const strips = new Map();
    const strip = (i) => {
      const q = (v) => Math.round(v / 85);
      const key = q(col[i * 3]) * 16 + q(col[i * 3 + 1]) * 4 + q(col[i * 3 + 2]);
      let s = strips.get(key);
      if (s) return s;
      const R = (key >> 4) * 85, G = ((key >> 2) & 3) * 85, B = (key & 3) * 85;
      s = mk(sw * RAMP.length, sh);
      const t = s.getContext('2d');
      t.scale(dpr, dpr);
      t.font = `700 ${font + 1}px ${MONO}`; t.textBaseline = 'middle'; t.textAlign = 'center';
      for (let k = 1; k < RAMP.length; k++) {
        const cx = (k * sw + sw / 2) / dpr, cy = sh / 2 / dpr;
        t.shadowColor = `rgb(${R},${G},${B})`; t.shadowBlur = font * 1.1;
        t.fillStyle = `rgb(${R},${G},${B})`;
        t.fillText(RAMP[k], cx, cy); t.fillText(RAMP[k], cx, cy); // second pass thickens the halo
        t.shadowBlur = 0;
        t.fillStyle = `rgba(255,${Math.min(255, G + 90)},${Math.min(255, B + 90)},0.4)`; // hot core
        t.fillText(RAMP[k], cx, cy);
      }
      strips.set(key, s);
      return s;
    };

    // lit cells + the soft colour wash under them (skipped where canvas filters are unavailable)
    const cells = [], lit = new Uint8Array(cols * rows);
    const wash = mk(w, h), wg = wash.getContext('2d');
    const washTmp = 'filter' in wg ? mk(w, h) : null, tg = washTmp?.getContext('2d');
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const lvl = RAMP.indexOf(grid[y][x]);
        if (lvl <= 0) continue;
        const i = y * cols + x;
        lit[i] = 1;
        const cx = (x + 0.5) * gx, cy = (y + 0.5) * gy;
        cells.push({ cx, cy, lvl, g: lvl, next: 0, sp: strip(i), w: 0.5 + Math.random() * 1.8, ph: Math.random() * 6.283,
          d: 0.35 + (cy / cssH) * 0.8 + Math.random() * 0.45 });
        if (tg) { tg.fillStyle = `rgba(${col[i * 3]},${col[i * 3 + 1]},${col[i * 3 + 2]},${0.25 + 0.4 * lum[i]})`; tg.fillRect((cx - gx) * dpr, (cy - gy * 0.6) * dpr, gx * 2 * dpr, gy * 1.2 * dpr); }
      }
    }
    if (tg) { wg.filter = `blur(${Math.round(font * 1.1 * dpr)}px)`; wg.drawImage(washTmp, 0, 0); }
    sparks.length = 0;
    L = { base, wash: tg ? wash : null, cells, lit, cols, rows, gx, gy, sw, sh, strip, cssW, cssH };
    return true;
  }

  const blit = (g, s, k, cx, cy, a) => {
    if (a <= 0.01) return;
    g.globalAlpha = a > 1 ? 1 : a;
    g.drawImage(s, k * L.sw, 0, L.sw, L.sh, Math.round(cx * dpr - L.sw / 2), Math.round(cy * dpr - L.sh / 2), L.sw, L.sh);
  };

  function draw(t = 0) {
    if (!L) return;
    const g = canvas.getContext('2d');
    const anim = !reduced, top = RAMP.length - 1;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.drawImage(L.base, 0, 0);
    g.globalCompositeOperation = 'lighter';
    if (L.wash) { g.globalAlpha = anim ? 0.62 + 0.12 * Math.sin(t * 0.7) : 0.66; g.drawImage(L.wash, 0, 0); }

    const intro = anim && introT0 >= 0 ? t - introT0 : 1e9;
    const sp = (t % SWEEP_S) / SWEEP_DUR, band = 54, sweepY = sp * (L.cssH + 2 * band) - band, sweep = anim && sp <= 1;
    const P = anim ? pointer : null, PR = POINTER_R;
    for (const c of L.cells) {
      if (!anim) { blit(g, c.sp, c.lvl, c.cx, c.cy, 0.95); continue; }
      const since = intro - c.d;
      if (since < 0) continue;
      if (t >= c.next) { c.g = nextGlyph(c.lvl, top, Math.random()); c.next = t + 0.25 + Math.random() * 2.4; }
      let a = 0.66 + 0.22 * Math.sin(t * c.w + c.ph) + 0.16 * Math.sin(c.cx * 0.02 + c.cy * 0.007 - t * 1.1), k = c.g, hot = 0;
      if (since < INTRO_SCRAMBLE) hot = 1 - since / INTRO_SCRAMBLE;
      if (sweep) { const dd = Math.abs(c.cy - sweepY); if (dd < band) hot = Math.max(hot, (1 - dd / band) * 0.85); }
      if (P) { const dd = Math.hypot(c.cx - P.x, c.cy - P.y); if (dd < PR) hot = Math.max(hot, 1 - dd / PR); }
      if (hot > 0) { a += 0.45 * hot; if (Math.random() < hot * 0.7) k = 1 + Math.floor(Math.random() * top); }
      if (since < 0.3) a *= since / 0.3;
      blit(g, c.sp, k, c.cx, c.cy, a);
    }

    if (anim) {
      // pointer: faint glyphs in the dark around it, like a torch over the city
      if (P) {
        const x0 = Math.max(0, Math.floor((P.x - PR) / L.gx)), x1 = Math.min(L.cols - 1, Math.ceil((P.x + PR) / L.gx));
        const y0 = Math.max(0, Math.floor((P.y - PR) / L.gy)), y1 = Math.min(L.rows - 1, Math.ceil((P.y + PR) / L.gy));
        const f = Math.floor(t * 8);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const i = y * L.cols + x;
          if (L.lit[i]) continue;
          const cx = (x + 0.5) * L.gx, cy = (y + 0.5) * L.gy, k2 = 1 - Math.hypot(cx - P.x, cy - P.y) / PR;
          if (k2 <= 0) continue;
          const hsh = ((x * 73856093) ^ (y * 19349663) ^ (f * 83492791)) >>> 0;
          if (hsh % 3 === 0) continue;
          blit(g, L.strip(i), 1 + (hsh % 3), cx, cy, 0.6 * k2);
        }
      }
      // sparks: a stray glyph flares up somewhere dark and fades
      const maxSparks = Math.max(3, Math.round(L.cols * L.rows * 0.006));
      if (sparks.length < maxSparks && Math.random() < 0.35) {
        const i = Math.floor(Math.random() * L.cols * L.rows);
        if (!L.lit[i]) sparks.push({ i, t0: t, life: 0.7 + Math.random() * 1.4, k: 1 + Math.floor(Math.random() * 3) });
      }
      for (let n = sparks.length - 1; n >= 0; n--) {
        const s = sparks[n], age = (t - s.t0) / s.life;
        if (age >= 1 || age < 0) { sparks.splice(n, 1); continue; }
        blit(g, L.strip(s.i), s.k, ((s.i % L.cols) + 0.5) * L.gx, (Math.floor(s.i / L.cols) + 0.5) * L.gy, 0.7 * Math.sin(Math.PI * age));
      }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  function tick(now) {
    raf = 0;
    if (!shouldRun()) return;
    if (introT0 < 0) introT0 = now / 1000; // first animated frame after login: the city decodes in
    if (now - last >= 1000 / FPS - 2) { last = now; draw(now / 1000); }
    raf = requestAnimationFrame(tick);
  }
  const shouldRun = () => !reduced && visible && !document.hidden && !shown && !!L && !document.documentElement.classList.contains('desk-login');
  function syncLoop() {
    if (shouldRun()) { if (!raf) raf = requestAnimationFrame(tick); }
    else { cancelAnimationFrame(raf); raf = 0; }
    if (!shown) draw(performance.now() / 1000); // one frame so a paused / reduced-motion panel is never blank
  }

  root.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = root.getBoundingClientRect();
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
  });
  root.addEventListener('pointerleave', () => { pointer = null; });

  function rebuild() { if (build()) syncLoop(); }

  img.onload = () => { imgReady = true; started = true; rebuild(); };
  img.onerror = () => { started = true; }; // no photo: the panel stays a dark box, the project view still works
  img.decoding = 'async';
  let requested = false;
  const request = () => { if (!requested) { requested = true; img.src = url; } }; // lazily: nothing is fetched while the panel is display:none (fallback mode)

  if (typeof ResizeObserver !== 'undefined') {
    let lastW = 0, lastH = 0, rebuildTimer = 0;
    new ResizeObserver(() => {
      const r = root.getBoundingClientRect();
      const cw = Math.round(r.width), chh = Math.round(r.height);
      if (!cw || !chh) return;
      request();
      if (cw === lastW && chh === lastH) return;
      lastW = cw; lastH = chh;
      if (!imgReady) return;
      clearTimeout(rebuildTimer); rebuildTimer = setTimeout(rebuild, REBUILD_MS); // the stale layers stay on screen meanwhile
    }).observe(root);
  } else request();
  if (typeof IntersectionObserver !== 'undefined') {
    new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; syncLoop(); }).observe(root);
  }
  new MutationObserver(syncLoop).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); // login shown/hidden
  document.addEventListener('visibilitychange', syncLoop);

  return {
    showProject(p) {
      wanted = p ?? null;
      if (wanted) return apply(wanted);
      if (!shown) return;
      if (!held()) arm();
    },
    get started() { return started; },
  };
}
