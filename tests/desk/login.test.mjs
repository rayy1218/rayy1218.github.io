import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowLogin, dotsFilled, createLogin } from '../../js/desk/login.js';

const store = (v) => ({ getItem: (k) => (k === 'desk.loggedIn' ? v : null), setItem(k, val) { this.set = [k, val]; } });

test('shouldShowLogin', () => {
  assert.equal(shouldShowLogin(store(null)), true);
  assert.equal(shouldShowLogin(store('1')), false);
  assert.equal(shouldShowLogin({ getItem() { throw new Error('denied'); } }), true);
});

test('dotsFilled', () => {
  assert.equal(dotsFilled(0.5), 7);
  assert.equal(dotsFilled(1), 14);
  assert.equal(dotsFilled(-1), 0);
  assert.equal(dotsFilled(2), 14);
  assert.equal(dotsFilled(NaN), 0);
  assert.equal(dotsFilled(0.5, 10), 5);
});

// Minimal fake DOM.
function el() {
  const cls = new Set();
  return { classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c), toggle: (c, f) => (f ? cls.add(c) : cls.delete(c)) },
    attrs: {}, listeners: {}, hidden: false, textContent: '',
    setAttribute(k, v) { this.attrs[k] = String(v); }, addEventListener(t, f) { this.listeners[t] = f; }, focus() { this.focused = true; } };
}
function fakeRoot() {
  const dots = Array.from({ length: 14 }, el);
  const parts = { prompt: el(), time: el(), date: el(), status: el(), bar: el() };
  const html = el();
  const root = el();
  const docListeners = {};
  root.ownerDocument = { documentElement: html, addEventListener(t, f) { docListeners[t] = f; }, removeEventListener(t) { delete docListeners[t]; }, docListeners };
  const behind = ['scene', 'panel', 'dock'].map(() => ({ inert: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; } }));
  root.ownerDocument.querySelectorAll = (s) => (s === '#scene, #panel, #dock' ? behind : []);
  root.querySelectorAll = (s) => (s === '.login-dot' ? dots : []);
  root.querySelector = (s) => parts[s.match(/data-login="(\w+)"/)?.[1]] ?? null;
  return { root, dots, parts, html, docListeners, behind };
}

test('setProgress fills dots', () => {
  const f = fakeRoot();
  const l = createLogin({ root: f.root, onUnlock() {}, storage: store(null) });
  l.setProgress(0.5);
  assert.equal(f.dots.filter((d) => d.classList.contains('on')).length, 7);
  l.setProgress(1);
  assert.equal(f.dots.filter((d) => d.classList.contains('on')).length, 14);
  assert.equal(f.parts.bar.attrs['aria-valuenow'], '100');
});

test('ready reveals prompt; unlock fires once and sets flag', () => {
  const f = fakeRoot();
  const s = store(null);
  let n = 0;
  const l = createLogin({ root: f.root, onUnlock: () => n++, storage: s });
  assert.equal(l.isShown, true);
  l.setReady();
  assert.equal(f.parts.prompt.hidden, false);
  l.unlock(); l.unlock();
  assert.equal(n, 1);
  assert.equal(l.isShown, false);
  assert.deepEqual(s.set, ['desk.loggedIn', '1']);
});

test('setFailed hides without calling onUnlock (no gesture); hidden when flag set', () => {
  const f = fakeRoot();
  let n = 0;
  const l = createLogin({ root: f.root, onUnlock: () => n++, storage: store(null) });
  l.setFailed();
  assert.equal(l.isShown, false);
  assert.equal(n, 0);
  assert.equal(f.html.classList.contains('desk-login'), false);
  assert.equal(f.root.classList.contains('done'), true);
  const g = fakeRoot();
  assert.equal(createLogin({ root: g.root, onUnlock() {}, storage: store('1') }).isShown, false);
});

test('Enter unlocks only once ready, and the key listener is removed after', () => {
  const f = fakeRoot();
  let n = 0;
  const l = createLogin({ root: f.root, onUnlock: () => n++, storage: store(null) });
  f.docListeners.keydown({ key: 'Enter', target: {} });
  assert.equal(n, 0);
  l.setReady();
  f.docListeners.keydown({ key: 'Enter', repeat: true, target: {} });
  assert.equal(n, 0);
  f.docListeners.keydown({ key: 'Enter', target: {} });
  assert.equal(n, 1);
  assert.equal(f.docListeners.keydown, undefined);
  assert.equal(f.html.classList.contains('desk-login'), false);
});

test('blocked storage does not throw', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(shouldShowLogin(bad), true);
  const f = fakeRoot();
  const l = createLogin({ root: f.root, onUnlock() {}, storage: bad });
  l.setReady(); l.unlock();
  assert.equal(l.isShown, false);
});

test('scene, panel and dock are inert + aria-hidden while the login shows, released on unlock and on failure, never set when skipped', () => {
  const quiet = (f) => f.behind.every((n) => n.inert === false && !('aria-hidden' in n.attrs));
  const f = fakeRoot();
  const l = createLogin({ root: f.root, onUnlock() {}, storage: store(null) });
  assert.ok(f.behind.every((n) => n.inert === true && n.attrs['aria-hidden'] === 'true'));
  l.setReady();
  assert.ok(f.behind.every((n) => n.inert), 'still inert once ready, until the user logs in');
  l.unlock();
  assert.ok(quiet(f));
  const g = fakeRoot();
  const m = createLogin({ root: g.root, onUnlock() {}, storage: store(null) });
  m.setFailed();
  assert.ok(quiet(g));
  const h = fakeRoot();
  createLogin({ root: h.root, onUnlock() {}, storage: store('1') });
  assert.ok(quiet(h));
});
