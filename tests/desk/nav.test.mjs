import test from 'node:test';
import assert from 'node:assert/strict';
import { createNav } from '../../js/desk/nav.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Slow scene: insert/eject take 40 ms; loaded is set when an insert ends and cleared when an eject ends.
// It records overlapping calls, which the real scene must never receive.
function rig() {
  const log = [];
  let active = 0;
  let overlap = 0;
  const focus = [];
  const scene = {
    loaded: null,
    focusCassette(slug, opts) { focus.push([slug, opts.ring]); },
    async insert(slug) {
      if (active++) overlap++;
      log.push(`insert ${slug}`);
      await wait(40);
      if (this.loaded) log.push('swap-eject');
      this.loaded = slug;
      active--;
    },
    async eject() {
      if (active++) overlap++;
      log.push('eject');
      await wait(40);
      this.loaded = null;
      active--;
    },
  };
  const entries = [{ state: null, path: '/' }];
  let at = 0;
  const loc = { get pathname() { return entries[at].path; } };
  let nav;
  const hist = {
    get length() { return entries.length; },
    get state() { return entries[at].state; },
    pushState(state, _t, path) { entries.length = at + 1; entries.push({ state, path }); at++; },
    replaceState(state, _t, path) { entries[at] = { state, path }; },
    forward() { if (at < entries.length - 1) at++; },
    // Like a browser: the location changes and popstate fires later, not synchronously.
    back() { setTimeout(() => { if (at > 0) { at--; nav.popstate(); } }, 5); },
  };
  const sounds = [];
  const sound = { play: (n) => sounds.push(n) };
  const windows = {
    current: null,
    async openPost(slug) { await wait(10); this.current = { kind: 'post', slug }; },
    async openDock(kind) { this.current = { kind }; },
    close() { if (!this.current) return; this.current = null; nav.afterClose(); },
  };
  nav = createNav({ scene: () => scene, projects: () => [{ slug: 'a' }, { slug: 'b' }], windows, sound, hist, loc });
  return { nav, scene, windows, hist, loc, log, sounds, focus, get overlap() { return overlap; }, entries, get at() { return at; } };
}

const settle = () => wait(250);

test('open then close ends ejected, URL / and one eject sound', async () => {
  const r = rig();
  await r.nav.open('a');
  assert.equal(r.loc.pathname, '/blog/a/');
  assert.equal(r.windows.current.slug, 'a');
  await r.nav.close();
  await settle();
  assert.equal(r.loc.pathname, '/');
  assert.equal(r.scene.loaded, null);
  assert.equal(r.sounds.filter((s) => s === 'eject').length, 1, 'eject sound exactly once per close');
  assert.equal(r.overlap, 0);
});

test('Esc or Eject during an insert cancels the open: tape returns, no window, URL /', async () => {
  const r = rig();
  const p = r.nav.open('a');
  await wait(15);
  r.nav.escape();
  await p;
  await settle();
  assert.equal(r.windows.current, null);
  assert.equal(r.loc.pathname, '/');
  assert.equal(r.scene.loaded, null);
  assert.equal(r.entries.length, 1, 'no history entry pushed');
  assert.equal(r.overlap, 0);
  assert.equal(r.sounds.filter((s) => s === 'insert').length, 0);
});

test('double open of the same slug inserts once', async () => {
  const r = rig();
  await Promise.all([r.nav.open('a'), r.nav.open('a')]);
  assert.equal(r.log.filter((l) => l === 'insert a').length, 1);
  assert.equal(r.sounds.filter((s) => s === 'insert').length, 1);
  assert.equal(r.entries.length, 2);
});

test('A then B swap never overlaps scene calls and keeps one history entry', async () => {
  const r = rig();
  await r.nav.open('a');
  await r.nav.open('b');
  assert.equal(r.overlap, 0);
  assert.equal(r.windows.current.slug, 'b');
  assert.equal(r.entries.length, 2);
  assert.equal(r.loc.pathname, '/blog/b/');
});

test('open B while A is still inserting cancels A, no overlap', async () => {
  const r = rig();
  const a = r.nav.open('a');
  await wait(10);
  const b = r.nav.open('b');
  await Promise.all([a, b]);
  assert.equal(r.overlap, 0);
  assert.equal(r.windows.current.slug, 'b');
  assert.equal(r.scene.loaded, 'b');
  assert.equal(r.log.includes('insert a'), true);
});

test('Back during a swap closes everything and does not push B', async () => {
  const r = rig();
  await r.nav.open('a');
  const b = r.nav.open('b');
  await wait(15);
  r.hist.back();
  await b;
  await settle();
  assert.equal(r.windows.current, null);
  assert.equal(r.scene.loaded, null);
  assert.equal(r.loc.pathname, '/');
  assert.equal(r.overlap, 0);
  assert.equal(r.sounds.filter((s) => s === 'eject').length, 1);
});

test('Esc close plus its history.back() popstate plays the eject sound once', async () => {
  const r = rig();
  await r.nav.open('a');
  await r.nav.close();
  await settle();
  assert.equal(r.sounds.filter((s) => s === 'eject').length, 1);
  assert.equal(r.at, 0);
});

test('close() then open B at once: the delayed popstate from close does not cancel B', async () => {
  const r = rig();
  await r.nav.open('a');
  const c = r.nav.close();
  const b = r.nav.open('b');
  await Promise.all([c, b]);
  await settle();
  assert.equal(r.windows.current?.slug, 'b');
  assert.equal(r.scene.loaded, 'b');
  assert.equal(r.overlap, 0);
});

test('Back after open closes the window', async () => {
  const r = rig();
  await r.nav.open('a');
  r.hist.back();
  await settle();
  assert.equal(r.windows.current, null);
});

test('boot restore: "/" carrying {slug} reopens that post and close replaces the URL', async () => {
  const r = rig();
  r.hist.replaceState({ slug: 'a' }, '', '/');
  await r.nav.open('a', { restore: true });
  assert.equal(r.windows.current.slug, 'a');
  assert.equal(r.loc.pathname, '/blog/a/');
  assert.equal(r.entries.length, 1);
  await r.nav.close();
  await settle();
  assert.equal(r.loc.pathname, '/');
  assert.equal(r.entries.length, 1);
  assert.equal(r.hist.state, null);
});

test('dock window over a post ejects the tape and resets the URL', async () => {
  const r = rig();
  await r.nav.open('a');
  await r.nav.openDock('about');
  await settle();
  assert.equal(r.windows.current.kind, 'about');
  assert.equal(r.scene.loaded, null);
  assert.equal(r.loc.pathname, '/');
  assert.equal(r.overlap, 0);
});

test('double Eject before the browser processes back() keeps the forward post entry', async () => {
  const r = rig();
  await r.nav.open('a');
  const first = r.nav.close();
  r.nav.afterClose(); // a second Eject click while history.back() is still pending
  await first;
  await settle();
  assert.equal(r.loc.pathname, '/');
  assert.equal(r.entries[1].path, '/blog/a/', 'forward entry must still be the post');
  r.hist.forward();
  assert.equal(r.loc.pathname, '/blog/a/');
});

test('swap A to B: one eject sound then one insert sound, nav ejects explicitly (scene never swaps itself)', async () => {
  const r = rig();
  await r.nav.open('a');
  r.sounds.length = 0;
  r.log.length = 0;
  await r.nav.open('b');
  assert.deepEqual(r.sounds, ['eject', 'insert']);
  assert.deepEqual(r.log, ['eject', 'insert b']);
  assert.equal(r.log.includes('swap-eject'), false);
  assert.equal(r.scene.loaded, 'b');
  await r.nav.close();
  await settle();
  assert.equal(r.sounds.filter((s) => s === 'eject').length, 2, 'the close ejects B once more');
});

test('swap cancelled by close while the eject runs: no insert, tape home, one eject sound', async () => {
  const r = rig();
  await r.nav.open('a');
  r.sounds.length = 0;
  const b = r.nav.open('b');
  await wait(15);
  r.nav.close(); // the window of A is still open: Esc closes it
  await b;
  await settle();
  assert.equal(r.scene.loaded, null);
  assert.equal(r.sounds.filter((s) => s === 'eject').length, 1);
  assert.equal(r.sounds.includes('insert'), false);
});

test('focus returns to the opener cassette; the ring only for keyboard opens', async () => {
  for (const [source, ring] of [['keyboard', true], ['pointer', false], ['touch', false], [undefined, false]]) {
    const r = rig();
    await r.nav.open('a', { source });
    assert.deepEqual(r.focus, []);
    await r.nav.close();
    await settle();
    assert.deepEqual(r.focus, [['a', ring]], `source ${source}`);
  }
});

test('focus return uses the cassette that started the open, also after a swap, cancel and Back', async () => {
  const r = rig();
  await r.nav.open('a', { source: 'keyboard' });
  await r.nav.open('b', { source: 'pointer' });
  await r.nav.close();
  await settle();
  assert.deepEqual(r.focus, [['b', false]]);
  const c = rig();
  const p = c.nav.open('a', { source: 'keyboard' });
  await wait(15);
  c.nav.escape();
  await p;
  await settle();
  assert.deepEqual(c.focus, [['a', true]], 'cancelled open still hands focus back');
  const d = rig();
  await d.nav.open('b', { source: 'touch' });
  d.hist.back();
  await settle();
  assert.deepEqual(d.focus, [['b', false]]);
});

test('a dock window over a post: focus ends on the dock button, not the cassette (cassette focus happens first)', async () => {
  const r = rig();
  const order = [];
  r.scene.focusCassette = (slug) => order.push(`cassette ${slug}`);
  await r.nav.open('a', { source: 'keyboard' });
  await r.nav.openDock('about', { focus: () => order.push('dock') });
  assert.deepEqual(order, ['cassette a', 'dock']);
});

test('two dock clicks while the eject of an open post runs: the later one wins, the stale one is dropped', async () => {
  const r = rig();
  await r.nav.open('a');
  const about = r.nav.openDock('about');
  const resume = r.nav.openDock('resume');
  await Promise.all([about, resume]);
  await settle();
  assert.equal(r.windows.current.kind, 'resume');
});
