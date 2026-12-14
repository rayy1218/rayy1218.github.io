// Tape sounds synthesised with Web Audio (no audio files). The context is created and resumed only in
// unlock(), which main.js calls from the login click. Before that, or when muted, play() is a silent no-op.

const KEY = 'desk.muted';
const DB24 = 0.063; // -24 dB

// Contract extension (additive, ruled acceptable): optional 2nd parameter `AudioCtor` injects an AudioContext
// constructor (null disables audio); it exists for unit tests and defaults to the browser AudioContext.
// A 3rd optional parameter `now` injects a millisecond clock (tests). The hover tick is rate-limited to one per HOVER_GAP_MS;
// a play() that is dropped for being muted or before unlock() does not count towards the gap.
export const HOVER_GAP_MS = 120;
export function createSound(storage, AudioCtor, now = () => globalThis.performance?.now?.() ?? Date.now()) {
  let store = storage;
  if (store === undefined) { try { store = globalThis.localStorage; } catch { store = null; } }
  const Ctor = AudioCtor === undefined ? (globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null) : AudioCtor;

  let muted = false;
  try { muted = store?.getItem(KEY) === '1'; } catch { /* storage blocked: start unmuted */ }
  let ctx = null;
  let noise = null;
  let lastHover = -Infinity;

  function noiseBuffer() {
    if (noise) return noise;
    const len = Math.floor(ctx.sampleRate * 0.25);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noise;
  }

  // Oscillator with an exponential-decay envelope.
  function tone(type, f0, f1, dur, peak, t0 = 0) {
    const t = ctx.currentTime + t0;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function burst(dur, peak, cutoff, t0 = 0) {
    const t = ctx.currentTime + t0;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = noiseBuffer();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(ctx.destination);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  const voices = {
    // Low thump plus a short noise burst, about 180 ms.
    insert() { tone('sine', 95, 42, 0.18, 0.55); burst(0.18, 0.22, 900); },
    // Short click followed by a small spring, about 120 ms.
    eject() { tone('square', 2400, 1200, 0.012, 0.12); tone('triangle', 640, 300, 0.11, 0.1, 0.01); burst(0.05, 0.05, 3000, 0.01); },
    // 20 ms tick at -24 dB.
    hover() { tone('sine', 2200, 2200, 0.02, DB24); },
  };

  return {
    async unlock() {
      if (!Ctor) return;
      try {
        ctx ??= new Ctor();
        if (ctx.state === 'suspended') await ctx.resume();
      } catch { ctx = null; }
    },
    play(name) {
      if (muted || !ctx || ctx.state === 'closed' || !voices[name]) return;
      if (name === 'hover') {
        const t = now();
        if (t - lastHover < HOVER_GAP_MS) return;
        lastHover = t;
      }
      try { voices[name](); } catch { /* audio must never break the page */ }
    },
    setMuted(m) {
      muted = !!m;
      try { store?.setItem(KEY, muted ? '1' : '0'); } catch { /* not persisted */ }
    },
    get muted() { return muted; },
  };
}
