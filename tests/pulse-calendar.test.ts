import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reportDue, reportFrequencies, reportWindow, swissDay } from '../lib/metrics/pulse-calendar';
import { policyMatch } from '../lib/policy/selection';

test('scheduled editions use completed Swiss dates, including simultaneous schedules', () => {
  const day = '2026-06-01';
  assert.equal(swissDay(new Date('2026-05-31T22:10:00Z')), day);
  assert.deepEqual(reportFrequencies.filter(frequency => reportDue(frequency, day)), ['daily', 'weekly', 'monthly']);
  assert.deepEqual(reportWindow('daily', day), { start: '2026-05-31', end: '2026-05-31' });
  assert.deepEqual(reportWindow('weekly', day), { start: '2026-05-25', end: '2026-05-31' });
  assert.deepEqual(reportWindow('monthly', '2028-03-01'), { start: '2028-02-01', end: '2028-02-29' });
});

test('editors can include terms, exclude matches and raise priority across accents', () => {
  const rules = { include: ['preapprentissage'], exclude: ['festival'], priority: ['formation'] };
  assert.deepEqual(policyMatch('PRÉAPPRENTISSAGE et formation', rules), { visible: true, priority: true });
  assert.equal(policyMatch('Festival de préapprentissage', rules).visible, false);
  assert.equal(policyMatch('Formation technique', rules).visible, false);
});
