import test from 'node:test';
import assert from 'node:assert/strict';
import { createSound } from '../../js/desk/sound.js';

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}

function fakeCtx() {
  const made = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = (kind) => { const n = { kind, connect(x) { return x; }, disconnect() {}, start() { n.started = true; }, stop() {}, frequency: param(), gain: param(), Q: param(), type: '' }; made.push(n); return n; };
  class Ctx {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 8000; this.destination = {}; Ctx.last = this; }
    async resume() { this.state = 'running'; }
    createOscillator() { return node('osc'); }
    createGain() { return node('gain'); }
    createBiquadFilter() { return node('filter'); }
    createBufferSource() { const n = node('src'); n.buffer = null; return n; }
    createBuffer(c, len) { return { getChannelData: () => new Float32Array(len) }; }
  }
  return { Ctx, made };
}

test('setMuted(true) writes "1" and a new instance reads it as muted', () => {
  const s = fakeStorage();
  const a = createSound(s);
  assert.equal(a.muted, false);
  a.setMuted(true);
  assert.equal(s.m.get('desk.muted'), '1');
  assert.equal(createSound(s).muted, true);
  a.setMuted(false);
  assert.equal(s.m.get('desk.muted'), '0');
  assert.equal(createSound(s).muted, false);
});

test('play() before unlock() is a silent no-op', () => {
  const { Ctx, made } = fakeCtx();
  const snd = createSound(fakeStorage(), Ctx);
  assert.doesNotThrow(() => { snd.play('insert'); snd.play('eject'); snd.play('hover'); });
  assert.equal(made.length, 0);
});

test('play() after unlock() builds nodes; muted or unknown names do nothing', async () => {
  const { Ctx, made } = fakeCtx();
  const snd = createSound(fakeStorage(), Ctx);
  await snd.unlock();
  for (const n of ['insert', 'eject', 'hover']) {
    const before = made.length;
    snd.play(n);
    assert.ok(made.length > before, `${n} made no nodes`);
  }
  const before = made.length;
  snd.play('nope');
  snd.setMuted(true);
  snd.play('insert');
  assert.equal(made.length, before);
});

test('unlock without Web Audio does not throw and play stays silent', async () => {
  const snd = createSound(fakeStorage(), null);
  await snd.unlock();
  assert.doesNotThrow(() => snd.play('insert'));
});

test('broken storage does not throw', () => {
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  const snd = createSound(bad);
  assert.equal(snd.muted, false);
  assert.doesNotThrow(() => snd.setMuted(true));
  assert.equal(snd.muted, true);
});

test('hover tick is rate-limited to one per 120 ms; muted or locked plays do not use up the gap', async () => {
  const { Ctx, made } = fakeCtx();
  let t = 1000;
  const snd = createSound(fakeStorage(), Ctx, () => t);
  snd.play('hover'); // before unlock: silent, and must not start the gap
  assert.equal(made.length, 0);
  await snd.unlock();
  snd.play('hover');
  const one = made.length;
  assert.ok(one > 0);
  t += 119; snd.play('hover');
  assert.equal(made.length, one, 'inside the gap');
  t += 1; snd.play('hover');
  assert.ok(made.length > one, 'at 120 ms it plays');
  const two = made.length;
  t += 200; snd.setMuted(true); snd.play('hover');
  assert.equal(made.length, two, 'muted');
  snd.setMuted(false); t += 1; snd.play('hover');
  assert.ok(made.length > two, 'a muted call must not have consumed the gap');
  const three = made.length;
  t += 1; snd.play('insert'); // other sounds are not limited
  assert.ok(made.length > three);
});
