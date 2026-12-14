import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePath, pathFor } from '../../js/desk/router.js';

test('home paths', () => {
  assert.deepEqual(parsePath('/'), { view: 'home' });
  assert.deepEqual(parsePath('/index.html'), { view: 'home' });
  assert.deepEqual(parsePath('/resume.html'), { view: 'home' });
});

test('post paths', () => {
  assert.deepEqual(parsePath('/blog/wallet/'), { view: 'post', slug: 'wallet' });
  assert.deepEqual(parsePath('/blog/wallet'), { view: 'post', slug: 'wallet' });
});

test('pathFor', () => {
  assert.equal(pathFor(null), '/');
  assert.equal(pathFor('wallet'), '/blog/wallet/');
});

test('malformed escapes and index.html', () => {
  assert.deepEqual(parsePath('/blog/%E0%A4%A/'), { view: 'home' });
  assert.deepEqual(parsePath('/blog/wallet/index.html'), { view: 'post', slug: 'wallet' });
});
