import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProjects } from '../../js/desk/projects.js';

const good = { slug: 'wallet', url: '/blog/wallet/', title: 'Wallet', date: '2026-12-11', dateLabel: 'Dec 2026',
  summary: 'x', stack: ['Kotlin'], demo: null, code: null };

test('parseProjects accepts the contract shape', () => {
  const out = parseProjects([good]);
  assert.equal(out.length, 1);
  assert.equal(out[0].slug, 'wallet');
  assert.deepEqual(out[0].stack, ['Kotlin']);
});

test('parseProjects throws bad projects on missing slug', () => {
  const { slug, ...rest } = good;
  assert.throws(() => parseProjects([rest]), /bad projects/);
});

test('parseProjects throws bad projects on non-array stack', () => {
  assert.throws(() => parseProjects([{ ...good, stack: 'Kotlin' }]), /bad projects/);
});

test('parseProjects throws on non-array input', () => {
  assert.throws(() => parseProjects({}), /bad projects/);
});

test('a post without stack (generated as []) parses; demo/code default to null', () => {
  const out = parseProjects([{ slug: 'a', url: '/blog/a/', title: 'A', date: '2026-01-01', dateLabel: 'Jan 2026', summary: '', stack: [] }]);
  assert.deepEqual(out[0].stack, []);
  assert.equal(out[0].demo, null);
  assert.equal(out[0].code, null);
});

test('stack null is rejected (the generator must emit [])', () => {
  assert.throws(() => parseProjects([{ ...good, stack: null }]), /bad projects/);
});
