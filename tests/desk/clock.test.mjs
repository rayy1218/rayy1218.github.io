import test from 'node:test';
import assert from 'node:assert/strict';
import { formatClock } from '../../js/desk/clock.js';

// Note: 14 December 2026 is a Monday (the plan text said Sunday; 13 December is the Sunday).
test('formatClock en-GB', () => {
  assert.deepEqual(formatClock(new Date(2026, 11, 14, 21, 4), 'en-GB'),
    { time: '21:04', date: 'Monday, 14 December' });
  assert.deepEqual(formatClock(new Date(2026, 11, 13, 9, 5), 'en-GB'),
    { time: '09:05', date: 'Sunday, 13 December' });
});

test('formatClock midnight is 00:00, not 24:00', () => {
  assert.equal(formatClock(new Date(2026, 11, 14, 0, 7), 'en-GB').time, '00:07');
});
