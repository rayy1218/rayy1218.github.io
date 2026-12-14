// Cassette label paper: pure text fitting (unit-tested) + the canvas painter.
//
// The label is drawn in a 150 x 84 "design px" space (paper 88 x 49 mm; a 28 px title is ~19 px on screen at 1280 x 800) and the canvas is scaled up
// by `scale` (4 on high, 3 on low): with mipmaps + anisotropy that stays crisp at the ~115 px a cassette is wide on screen.
import { rng } from './textures.js';

export const LABEL_W = 150;
export const LABEL_H = 84; // paper is 88 x 49 mm; the window is cut out of it (see cassette.js)
export const LABEL_MAX_PX = 28;
export const LABEL_MIN_PX = 16;
const PAD = 10;

// Bundled handwriting face (Caveat 600, Latin subset, SIL OFL 1.1, assets/desk/fonts/) so the label looks the same on every OS.
// System faces only matter until it loads, or if it fails to.
export const TITLE_FONT = '"DeskHand", "Segoe Print", "Bradley Hand", cursive';
const font = (px) => `600 ${px}px ${TITLE_FONT}`;
let fontPromise = null;

// fitLabelText(text, maxWidthPx, measure) -> { text, sizePx }
//   measure(s) = width of s at the 28 px reference size; widths at other sizes are scaled linearly.
//   Starts at 28 px, shrinks one pixel at a time to 16 px, then truncates with an ellipsis.
export function fitLabelText(text, maxWidthPx, measure) {
  const w = (s, size) => (measure(s) * size) / LABEL_MAX_PX;
  for (let size = LABEL_MAX_PX; size >= LABEL_MIN_PX; size--) {
    if (w(text, size) <= maxWidthPx) return { text, sizePx: size };
  }
  let t = text;
  while (t.length && w(t.trimEnd() + '…', LABEL_MIN_PX) > maxWidthPx) t = t.slice(0, -1);
  return { text: t.trimEnd() + '…', sizePx: LABEL_MIN_PX };
}

// fitLabelLines: like fitLabelText, but a title that would be truncated on one line is first tried on two balanced lines
// (split at a space) at up to TWO_LINE_MAX_PX. -> { lines: string[], sizePx }.
export const TWO_LINE_MAX_PX = 19;
export function fitLabelLines(text, maxWidthPx, measure) {
  const one = fitLabelText(text, maxWidthPx, measure);
  if (one.text === text) return { lines: [text], sizePx: one.sizePx };
  let best = null;
  for (let i = 1; i < text.length - 1; i++) {
    if (text[i] !== ' ') continue;
    const a = text.slice(0, i).trim(), b = text.slice(i + 1).trim();
    const worst = Math.max(measure(a), measure(b));
    if (!best || worst < best.worst) best = { a, b, worst };
  }
  if (best) {
    const fa = fitLabelText(best.a, maxWidthPx, measure), fb = fitLabelText(best.b, maxWidthPx, measure);
    if (fa.text === best.a && fb.text === best.b) return { lines: [best.a, best.b], sizePx: Math.min(fa.sizePx, fb.sizePx, TWO_LINE_MAX_PX) };
  }
  return { lines: [one.text], sizePx: one.sizePx };
}

// Paint the label for `project` into `canvas` (any size with the 150:84 aspect). Safe to call again once the font has loaded.
// Layout (design px): title strip y 0..43 above the window (one-line titles: date row on top, title below), window hole y 43..74 (not painted by the mesh), strip below.
export function drawLabel(canvas, project, { scale = canvas.width / LABEL_W, seed = 1 } = {}) {
  const g = canvas.getContext('2d');
  const r = rng(seed * 7919 + 13);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.fillStyle = '#e8dcc0'; g.fillRect(0, 0, LABEL_W, LABEL_H);
  const grad = g.createLinearGradient(0, 0, 0, LABEL_H);
  grad.addColorStop(0, 'rgba(255,250,235,0.35)'); grad.addColorStop(1, 'rgba(120,90,50,0.12)');
  g.fillStyle = grad; g.fillRect(0, 0, LABEL_W, LABEL_H);
  // printed side-A band
  g.fillStyle = '#b3342a'; g.fillRect(0, 0, 6, LABEL_H);
  g.fillStyle = '#e8dcc0'; g.font = `700 7px ${TITLE_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('A', 3, 8);

  // handwritten title in blue ballpoint; long titles go on two lines instead of being cut
  const measure = (t) => { g.font = font(LABEL_MAX_PX); return g.measureText(t).width; };
  const fit = fitLabelLines(project.title ?? '', LABEL_W - PAD - 8, measure);
  g.save();
  g.rotate(-0.01);
  g.font = font(fit.sizePx);
  g.fillStyle = g.strokeStyle = '#1b2f8c'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  fit.lines.forEach((line, i) => {
    const y = fit.lines.length === 1 ? 37 : 17 + i * 20;
    g.lineWidth = 0.5; g.strokeText(line, PAD, y); g.fillText(line, PAD, y);
    // the writing sits on a ruled line
    g.save(); g.strokeStyle = 'rgba(70,90,140,0.4)'; g.lineWidth = 0.5;
    g.beginPath(); g.moveTo(PAD - 2, y + 2.2); g.lineTo(LABEL_W - 5, y + 2.2); g.stroke(); g.restore();
  });
  g.restore();

  // date: one-line titles leave room for a larger date in the header row (readable at 1280 x 800); two-line titles keep it in the strip under the window
  g.textBaseline = 'alphabetic';
  g.fillStyle = 'rgba(30,30,40,0.86)'; g.textAlign = 'left';
  if (fit.lines.length === 1) { g.font = font(14); g.fillText(project.dateLabel ?? '', PAD, 11); }
  else { g.font = `700 ${12}px ${TITLE_FONT}`; g.fillText(project.dateLabel ?? '', PAD, 82.5); }
  g.fillStyle = 'rgba(40,36,30,0.55)'; g.font = font(7); g.textAlign = 'right';
  g.fillText('C-60', LABEL_W - 6, 82);

  // wear: faint scuffs and a darker edge
  g.globalAlpha = 0.07; g.strokeStyle = '#4a3a22'; g.lineWidth = 0.4;
  for (let i = 0; i < 14; i++) {
    const x = r() * LABEL_W, y = r() * LABEL_H;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 30, y + (r() - 0.5) * 6); g.stroke();
  }
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(80,60,30,0.35)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, LABEL_W - 1, LABEL_H - 1);
  g.setTransform(1, 0, 0, 1, 0, 0);
  return fit;
}

// Loads the bundled label font. Resolves true when it is available, false after `timeoutMs` or on failure (labels then use the fallback
// stack; call this again later and redraw if it resolves true). Safe in node (resolves true).
export function labelFontsReady(timeoutMs = 1500) {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(true);
  if (!fontPromise) {
    const url = new URL('../../../assets/desk/fonts/caveat-600-latin.woff2', import.meta.url).href;
    const face = new FontFace('DeskHand', `url(${url})`, { weight: '600' });
    fontPromise = face.load().then(() => { document.fonts.add(face); return true; }).catch(() => false);
  }
  return Promise.race([fontPromise, new Promise((r) => setTimeout(() => r(false), timeoutMs))]);
}
// Resolves true once the font is in, however late (used for the redraw after a timed-out first pass).
export const labelFontLoaded = () => (fontPromise ?? Promise.resolve(false));
