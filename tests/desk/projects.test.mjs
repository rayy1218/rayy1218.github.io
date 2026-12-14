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
