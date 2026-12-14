// AI Radar's Tour (docs/radar-plan.md E8, E11): the frames that follow a spoken script, the estimated word times
// without audio, and the framed pages' addresses. No database and no model.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedHref } from '../lib/embed';
import type { ScriptStep } from '../lib/radar/script';
import { scriptText } from '../lib/radar/script';
import { speechPlan } from '../lib/radar/speech';
import { estimatedTimes, frameAt, SECONDS_PER_CHARACTER, tourFrames } from '../lib/radar/tour';
import type { Figure } from '../lib/radar/types';

const cantons: Figure = {
  id: 'figure-1', kind: 'bars', title: 'IT jobs by canton', note: '', links: [], unit: 'jobs', more: 0,
  rows: [{ label: 'Zürich', value: 274, share: 0.3, href: null }, { label: 'Genève', value: 22, share: 0.09, href: null }],
  view: { href: '/builder?x=canton&view=map', target: 'result' },
};
const key: Figure = {
  id: 'figure-2', kind: 'numbers', title: 'Key figures', note: '', links: [], numbers: [{ label: 'IT jobs', value: '900', detail: '' }],
  view: { href: '/?entry=1', target: 'key-figures' },
};

test('a framed page keeps its address and anchor, with embed=1', () => {
  assert.equal(embedHref('/'), '/?embed=1');
  assert.equal(embedHref('/builder?x=canton&view=map'), '/builder?x=canton&view=map&embed=1');
  assert.equal(embedHref('/?entry=1&trend=6#trends'), '/?entry=1&trend=6&embed=1#trends');
  assert.equal(embedHref('/?embed=1'), '/?embed=1', 'not twice');
});

test('each step shows its figure\'s page, and each cue lights its row from its word on', () => {
  const steps: ScriptStep[] = [
    { say: 'Больше всего вакансий для новичков в **Цюрихе**: 274.', figure: 'figure-1', cues: [{ word: 'Цюрихе', row: 'Zürich' }] },
    { say: 'Затем идёт Женева, и снова Цюрихе нет.', figure: 'figure-1', cues: [{ word: 'Женева', row: 'Genève' }, { word: 'нет', row: null }] },
    { say: 'Всего 900 вакансий.', figure: 'figure-2', cues: [] },
  ];
  const text = scriptText(steps);
  const plan = speechPlan(text);
  const index = (word: string, from = 0) => plan.words.findIndex(item => item.from >= from && text.slice(item.from, item.to).replace(/\*/g, '').startsWith(word));
  const frames = tourFrames(text, steps, [cantons, key]);
  const second = text.indexOf('Затем');
  assert.deepEqual(frames.map(frame => [frame.word, frame.step, frame.view?.target, frame.rows]), [
    [0, 0, 'result', []],
    [index('Цюрихе'), 0, 'result', ['Zürich']],
    [index('Затем'), 1, 'result', []],
    [index('Женева', second), 1, 'result', ['Genève']],
    [index('Всего'), 2, 'key-figures', []],
  ]);
  assert.equal(frames[0].view?.href, '/builder?x=canton&view=map');
  assert.equal(frames[0].view?.title, 'IT jobs by canton');

  // The frame on screen is the last one whose word has started; before the first word, the first.
  assert.equal(frameAt(frames, -1), frames[0]);
  assert.equal(frameAt(frames, index('Цюрихе') - 1), frames[0]);
  assert.equal(frameAt(frames, index('Цюрихе')), frames[1]);
  assert.equal(frameAt(frames, plan.words.length + 5), frames[4]);
  assert.equal(frameAt([], 3), null);
});

test('a lit row gives way to the next named one; rows named together stay lit together', () => {
  const steps: ScriptStep[] = [{
    say: 'Zürich and Genève lead, while far behind them in the whole list comes Bern.', figure: 'figure-1',
    cues: [{ word: 'Zürich', row: 'Zürich' }, { word: 'Genève', row: 'Genève' }, { word: 'Bern', row: 'Bern' }],
  }];
  assert.deepEqual(tourFrames(scriptText(steps), steps, [cantons]).map(frame => frame.rows),
    [[], ['Zürich'], ['Zürich', 'Genève'], ['Bern']]);
  const listed: ScriptStep[] = [{ say: 'Zürich (274), Genève (22).', figure: 'figure-1', cues: [{ word: 'Zürich', row: 'Zürich' }, { word: 'Genève', row: 'Genève' }] }];
  assert.deepEqual(tourFrames(scriptText(listed), listed, [cantons]).map(frame => frame.rows), [[], ['Zürich'], ['Genève']], 'a number between two names');
});

test('an answer without a script shows its first figure with a page; without figures, nothing', () => {
  const frames = tourFrames('There are **900** IT jobs.', null, [{ ...cantons, view: undefined }, key]);
  assert.deepEqual(frames, [{ word: 0, step: 0, view: { href: '/?entry=1', target: 'key-figures', title: 'Key figures' }, rows: [] }]);
  assert.deepEqual(tourFrames('Nothing to show.', null, []), []);
});

test('without audio, words are timed at a reading pace in their order', () => {
  const plan = speechPlan('In Zürich, **274** jobs.\nGenève follows.');
  const times = estimatedTimes(plan);
  assert.equal(times.length, plan.words.length);
  assert.deepEqual(times[0], [0, 2 * SECONDS_PER_CHARACTER]);
  assert.ok(times.every(([start, end], index) => end > start && (index === 0 || start >= times[index - 1][1])));
});
