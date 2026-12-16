// "Your next step" on Data Sources and Quality (docs/guided-data-plan.md §3): the order of the choices.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingDays, nextStep, type DataState } from '../lib/pipeline/next-step';

const quiet: DataState = { running: null, waiting: null, unread: { texts: 0, usd: 0 }, unchecked: null, loadedThrough: null };

test('the next step is chosen by the state, first match wins', () => {
  const all: DataState = {
    running: { id: 'a1', label: 'Download' }, waiting: { id: 'u1' }, unread: { texts: 3, usd: 0.01 }, unchecked: 'TechMap', loadedThrough: '2026-11-06',
  };
  assert.equal(nextStep(all).kind, 'watch');
  assert.equal(nextStep(all).href, '/quality?task=a1');
  assert.equal(nextStep({ ...all, running: null }).href, '/quality?upload=u1');
  const read = nextStep({ ...all, running: null, waiting: null });
  assert.equal(read.kind, 'read');
  assert.match(read.title, /3 new postings/);
  assert.match(read.text, /USD 0\.010/);
  assert.equal(nextStep({ ...quiet, unchecked: 'TechMap' }).kind, 'check');
  const add = nextStep({ ...quiet, loadedThrough: '2026-11-06' });
  assert.equal(add.kind, 'add');
  assert.match(add.text, /6 Nov 2026/);
  assert.equal(add.href, '/quality?add=source');
});

test('the missing days run from the day after the last load to yesterday', () => {
  assert.deepEqual(missingDays('2026-11-06', '2026-12-14'), { from: '2026-11-07', to: '2026-12-13', days: 37 });
  assert.equal(missingDays('2026-12-13', '2026-12-14'), null);
  assert.equal(missingDays(null, '2026-12-14'), null);
});
