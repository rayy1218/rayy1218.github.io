// Right-hand panel (Task 7). Idle: a real Tokyo night photo, dimmed, with its bright areas redrawn as glowing coloured ASCII glyphs.
// Hover/focus: the project's title, date, summary, stack chips and demo/code links over the dimmed picture.
//
//   createPanel({root, imageUrl}) -> {showProject(p | null)}
//   - showProject(null) does not clear at once: the last project stays for HOLD_MS (1.5 s) so its links stay clickable, and for as long as the
//     pointer is over the panel. showProject(other) swaps immediately.
//   - The glyph grid is computed once per resize (pure toGlyphGrid in ascii.js) and pre-rendered into two glow layers; the 12 fps animation
//     only composites them with a flicker alpha. Reduced motion: one static frame, no flicker. Paused when hidden / off-screen / a project is shown.
//   - Container size comes from CSS (see css/desk-panel.css for the variables).
import { toGlyphGrid } from './ascii.js';

export const HOLD_MS = 1500;
export const FPS = 12;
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
  // main.js (stream B) still passes the placeholder '/assets/desk/panel.jpg'; the real, credited asset is tokyo-night.jpg.
  const url = imageUrl && !/\/panel\.jpg$/.test(imageUrl) ? imageUrl : DEFAULT_IMAGE;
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
  const img = new Image();
  let imgReady = false;
  const layers = { base: null, a: null, b: null };
  let w = 0, h = 0, dpr = 1, raf = 0, last = 0, visible = true, started = false;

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

    // glyph grid, computed once per resize
    const font = cssW < 300 || cssH < 260 ? 11 : 13;
    const cw = font * 0.6, ch = font * 1.18;
    const cols = Math.max(8, Math.floor(cssW / cw)), rows = Math.max(4, Math.floor(cssH / ch));
    const probe = mk(cols, rows), pg = probe.getContext('2d', { willReadFrequently: true });
    cover(pg, cols, rows);
    const px = pg.getImageData(0, 0, cols, rows).data;
    const grid = toGlyphGrid(glyphLuminance(px, cols, rows), cols, rows, RAMP);

    const la = mk(w, h), lb = mk(w, h), ga = la.getContext('2d'), gb = lb.getContext('2d');
    for (const g of [ga, gb]) {
      g.scale(dpr, dpr);
      g.font = `700 ${font + 1}px ${MONO}`; g.textBaseline = 'middle'; g.textAlign = 'center';
    }
    const gx = cssW / cols, gy = cssH / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const c = grid[y][x];
        if (c === ' ') continue;
        const i = (y * cols + x) * 4;
        // local colour, pushed brighter and more saturated so it reads as light
        let R = px[i], G = px[i + 1], B = px[i + 2];
        const grey = (R + G + B) / 3, m = Math.max(R, G, B, 1), k = 255 / m;
        const lift = (v) => Math.max(0, Math.min(255, Math.round((grey + (v - grey) * 1.9) * k * 0.9)));
        R = lift(R); G = lift(G); B = lift(B);
        const g = ((x * 73856093) ^ (y * 19349663)) % 10 < 3 ? gb : ga;
        const cx = (x + 0.5) * gx, cy = (y + 0.5) * gy;
        g.shadowColor = `rgb(${R},${G},${B})`; g.shadowBlur = font * 1.8;
        g.fillStyle = `rgb(${R},${G},${B})`;
        g.fillText(c, cx, cy);
        g.fillText(c, cx, cy); // second pass thickens the halo
        g.shadowBlur = 0;
        g.fillStyle = `rgba(255,${Math.min(255, G + 90)},${Math.min(255, B + 90)},0.4)`; // hot core
        g.fillText(c, cx, cy);
      }
    }
    for (const L of [la, lb]) { // soft halo: a blurred copy added on top (skipped where canvas filters are unavailable)
      const t = L.getContext('2d');
      if (!('filter' in t)) continue;
      const tmp = mk(w, h), tg = tmp.getContext('2d');
      tg.filter = `blur(${Math.round(font * 0.9 * dpr)}px)`; tg.drawImage(L, 0, 0);
      t.globalCompositeOperation = 'lighter'; t.globalAlpha = 0.6; t.drawImage(tmp, 0, 0);
    }
    layers.base = base; layers.a = la; layers.b = lb;
    return true;
  }

  const rnd = (t, s) => { const v = Math.sin(t * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };

  function draw(t = 0) {
    if (!layers.base) return;
    const g = canvas.getContext('2d');
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.drawImage(layers.base, 0, 0);
    g.globalCompositeOperation = 'lighter';
    let aa = 1, ab = 1;
    if (!reduced) { // gentle breathing + the odd dip on the sparse layer
      aa = 0.86 + 0.14 * Math.sin(t * 1.7) * 0.5 + 0.07 * (rnd(Math.floor(t * FPS), 1) - 0.5);
      ab = 0.7 + 0.3 * rnd(Math.floor(t * FPS), 2) * (rnd(Math.floor(t * 3), 3) > 0.8 ? 0.5 : 1);
    }
    g.globalAlpha = aa; g.drawImage(layers.a, 0, 0);
    g.globalAlpha = ab; g.drawImage(layers.b, 0, 0);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  function tick(now) {
    raf = 0;
    if (!shouldRun()) return;
    if (now - last >= 1000 / FPS - 2) { last = now; draw(now / 1000); }
    raf = requestAnimationFrame(tick);
  }
  const shouldRun = () => !reduced && visible && !document.hidden && !shown && !!layers.base && !document.documentElement.classList.contains('desk-login');
  function syncLoop() {
    if (shouldRun()) { if (!raf) raf = requestAnimationFrame(tick); }
    else { cancelAnimationFrame(raf); raf = 0; }
    if (!shown) draw(performance.now() / 1000); // one frame so a paused / reduced-motion panel is never blank
  }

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
