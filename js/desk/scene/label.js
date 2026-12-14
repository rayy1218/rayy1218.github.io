// Cassette label paper: pure text fitting (unit-tested) + the canvas painter.
//
// The label is drawn in a 150 x 58 "design px" space (the paper is 88 x 34 mm; 28 px title = ~19 px on screen at 1280 x 800) and the canvas is scaled up by `scale`
// (6 on high, 4 on low) so the text stays crisp at the ~115 px a cassette is wide on a 1280 x 800 screen.
import { rng } from './textures.js';

export const LABEL_W = 150;
export const LABEL_H = 58;
const K = LABEL_W / 200; // the paper decoration is laid out on a 200 x 77 grid and scaled by K; the text is in real design px
export const LABEL_MAX_PX = 28;
export const LABEL_MIN_PX = 16;
const PAD = 9;

// Page fonts first (already loaded by the layout), then common handwriting faces, then the system cursive.
export const TITLE_FONT = '"Bradley Hand", "Segoe Print", "Comic Neue", "Z003", "Apple Chancery", cursive';
export const DATE_FONT = '"JetBrains Mono", ui-monospace, monospace';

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
export const TWO_LINE_MAX_PX = 22;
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

// Paint the label for `project` into `canvas` (any size with the 200:77 aspect). Safe to call again once web fonts have loaded.
export function drawLabel(canvas, project, { scale = canvas.width / LABEL_W, seed = 1 } = {}) {
  const g = canvas.getContext('2d');
  const r = rng(seed * 7919 + 13);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.save(); g.scale(K, K);
  const W = 200, H = 77;
  // paper
  g.fillStyle = '#e8dcc0'; g.fillRect(0, 0, W, H);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, 'rgba(255,250,235,0.35)'); grad.addColorStop(1, 'rgba(120,90,50,0.12)');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // printed side-A band: red stripe + corner marks, like a stock label
  g.fillStyle = '#b3342a'; g.fillRect(0, 0, 9, H);
  g.fillStyle = '#e8dcc0'; g.font = `700 11px ${DATE_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('A', 4.5, 10);
  // ruled lines
  g.strokeStyle = 'rgba(70,90,140,0.38)'; g.lineWidth = 0.6;
  for (const y of [50, 62, 72]) { g.beginPath(); g.moveTo(12, y); g.lineTo(W - 6, y); g.stroke(); }
  // printed spec
  g.fillStyle = 'rgba(40,36,30,0.7)'; g.font = `500 7px ${DATE_FONT}`; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.fillText('C-60  NORMAL BIAS', W - 7, 9);

  g.restore();

  // handwritten title in blue ballpoint, slightly off-level; long titles go on two lines instead of being cut
  const measure = (t) => { g.font = `${LABEL_MAX_PX}px ${TITLE_FONT}`; return g.measureText(t).width; };
  const fit = fitLabelLines(project.title ?? '', LABEL_W - PAD - 8, measure);
  g.save();
  g.rotate(-0.012);
  g.font = `${fit.sizePx}px ${TITLE_FONT}`;
  g.fillStyle = g.strokeStyle = '#1b2f8c'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.lineWidth = 0.7; g.lineJoin = 'round'; // pen pressure: a touch heavier than the thin cursive face
  fit.lines.forEach((line, i) => {
    const y = fit.lines.length === 1 ? 33 : 22 + i * 19;
    g.strokeText(line, PAD, y); g.fillText(line, PAD, y);
  });
  g.restore();

  // date line, small, typed
  g.fillStyle = 'rgba(30,30,40,0.78)'; g.font = `500 8px ${DATE_FONT}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText(project.dateLabel ?? '', PAD, 52);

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

// Resolves once the page fonts the label uses are in (or after `timeoutMs`, so a slow font CDN never blocks the scene).
export function labelFontsReady(timeoutMs = 1500) {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const loads = Promise.all([
    document.fonts.load('500 10px "JetBrains Mono"', 'A0'),
    document.fonts.load(`${LABEL_MAX_PX}px ${TITLE_FONT}`, 'Aa'),
  ]).catch(() => {}).then(() => document.fonts.ready);
  return Promise.race([loads, new Promise((r) => setTimeout(r, timeoutMs))]);
}
