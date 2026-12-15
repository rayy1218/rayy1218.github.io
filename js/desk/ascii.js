// Pure luminance -> glyph mapping for the Tokyo panel. No DOM, so it is unit tested.
// lum: row-major luminance 0..1 (cols * rows values). Returns one string per row.
export function toGlyphGrid(lum, cols, rows, ramp = ' .:-=+*#%@') {
  const top = ramp.length - 1;
  const out = [];
  for (let y = 0; y < rows; y++) {
    let s = '';
    for (let x = 0; x < cols; x++) {
      const v = lum[y * cols + x];
      const t = v > 0 ? (v < 1 ? v : 1) : 0; // clamps NaN to 0 too
      s += ramp[Math.round(t * top)];
    }
    out.push(s);
  }
  return out;
}

// Reshuffle step for the animated panel: a cell's glyph wanders one step either side of its own density level, never to blank (0).
// r: a random number in [0, 1).
export function nextGlyph(lvl, top, r) {
  const k = lvl + (r < 1 / 3 ? -1 : r < 2 / 3 ? 0 : 1);
  return k < 1 ? 1 : k > top ? top : k;
}
