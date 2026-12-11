// Shown answers (docs/radar-plan.md E7, E12): the script check and the follow-up questions, without a database or
// a model. The engine's use of them is in tests/radar.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScript, cleanFollowUps, rowLabels, SCRIPT_LIMITS, scriptText, shownDraft, splitFollowUps, wordIn } from '../lib/radar/script';
import type { Figure } from '../lib/radar/types';

const bars: Figure = {
  id: 'figure-1', kind: 'bars', title: 'IT jobs by canton', note: '', links: [], unit: 'jobs', more: 0,
  rows: [{ label: 'Zürich', value: 274, share: 0.3, href: null }, { label: 'Bern', value: 120, share: 0.13, href: null }],
};
const table: Figure = {
  id: 'figure-2', kind: 'table', title: 'IT jobs by role and beginners', note: '', links: [], columns: ['yes', 'no'],
  rows: [{ label: 'Software development', cells: [] }],
};
const context = { figures: [bars, table], grounds: [274, 120, 30, 13], question: 'Где больше всего IT-вакансий?' };

test('a cue word must stand in its sentence as a whole word, in any case', () => {
  assert.ok(wordIn('Цюрих', 'Больше всего вакансий в Цюрихе и в Цюрих.'));
  assert.ok(wordIn('zürich', 'In Zürich, 274 jobs.'));
  assert.ok(wordIn('IT jobs', 'There are 274 IT jobs.'));
  assert.ok(!wordIn('Bern', 'Bernese Oberland'));
  assert.ok(!wordIn('C', 'C# and C++'), 'a letter inside a name is not a word of the sentence');
  assert.ok(wordIn('C++', 'C++ is asked for.'));
});

test('a cue can light up the rows, columns, series or numbers of a figure', () => {
  assert.deepEqual(rowLabels(bars), ['Zürich', 'Bern']);
  assert.deepEqual(rowLabels(table), ['Software development', 'yes', 'no']);
});

test('a script passes when its numbers, figures and words are right; slips are left out', () => {
  const checked = checkScript({
    steps: [
      { say: 'Больше всего вакансий в **Цюрихе**: 274, это 30 %.', figure: 'figure-1', cues: [{ word: 'Цюрихе', row: 'zürich' }, { word: 'Женеве', row: 'Genève' }] },
      { say: '  Затем идёт Берн:   120. ', figure: 'figure-1', cues: [{ word: 'Берн', row: 'Bern' }, { word: 'Берн', row: 'Bern' }, { word: '120', row: null }, { word: 'идёт', row: null }] },
      { say: 'Это демо-данные.' },
    ],
    follow_ups: ['Где больше всего вакансий для новичков?'],
  }, context);
  assert.ok(checked.ok);
  assert.deepEqual(checked.steps, [
    { say: 'Больше всего вакансий в **Цюрихе**: 274, это 30 %.', figure: 'figure-1', cues: [{ word: 'Цюрихе', row: 'Zürich' }] },
    { say: 'Затем идёт Берн: 120.', figure: 'figure-1', cues: [{ word: 'Берн', row: 'Bern' }, { word: '120', row: null }, { word: 'идёт', row: null }] },
    { say: 'Это демо-данные.', figure: 'figure-1', cues: [] },
  ]);
  assert.deepEqual(checked.dropped, ['step 1: cue "Женеве" is not in its sentence']);
  assert.deepEqual(checked.followUps, ['Где больше всего вакансий для новичков?']);
  assert.equal(scriptText(checked.steps), 'Больше всего вакансий в **Цюрихе**: 274, это 30 %.\nЗатем идёт Берн: 120.\nЭто демо-данные.');
});

test('what the model left out is filled in: the figure stays, the rows it names light up', () => {
  const filled = checkScript({ steps: [
    { say: 'Bern has 120 jobs, Zürich 274.' },
    { say: 'Software development leads; no other role comes close.', figure: 'figure-2' },
    { say: 'That is the demo data, not Bern alone.' },
  ] }, context);
  assert.ok(filled.ok);
  assert.deepEqual(filled.steps.map(step => [step.figure, step.cues.map(cue => `${cue.word}>${cue.row}`)]), [
    ['figure-2', []],
    ['figure-2', ['Software development>Software development']],
    ['figure-2', []],
  ], 'the first steps take the first figure named; the columns of a table ("no") are not cued');
  const first = checkScript({ steps: [{ say: 'Bern has 120 jobs, Zürich 274.' }] }, context);
  assert.ok(first.ok);
  assert.deepEqual(first.steps[0], { say: 'Bern has 120 jobs, Zürich 274.', figure: 'figure-1', cues: [{ word: 'Bern', row: 'Bern' }, { word: 'Zürich', row: 'Zürich' }] },
    'no figure named: the first of the answer; cues in the order they are said');
  const none = checkScript({ steps: [{ say: 'Nothing to show.' }] }, { ...context, figures: [] });
  assert.ok(none.ok && none.steps[0].figure === null);
});

test('a row the sentence speaks of by its number gets a cue, when the number belongs to one row only', () => {
  const checked = checkScript({ steps: [
    { say: 'В Цюрихе 274 вакансии, в Берне 13 %.', figure: 'figure-1' },
    { say: 'Всего 30 вакансий и 13 вакансий.', figure: 'figure-1' },
  ] }, context);
  assert.ok(checked.ok);
  assert.deepEqual(checked.steps.map(step => step.cues), [
    [{ word: '274', row: 'Zürich' }, { word: '13 %', row: 'Bern' }],
    [],
  ], 'a count without a percent sign is not a share');
});

test('a script fails on what would show something false, and says what to fix', () => {
  const failed = (raw: unknown) => { const result = checkScript(raw, context); assert.ok(!result.ok); return result.errors; };
  assert.deepEqual(failed(null), ['"steps" must be a list of 1 to 6 steps.']);
  assert.deepEqual(failed({ steps: [] }), ['"steps" must be a list of 1 to 6 steps.']);
  assert.deepEqual(failed({ steps: [{ say: 'В Цюрихе 275 вакансий и 31 %.', figure: 'figure-1' }] }), ['step 1: 275, 31 % do not appear in any tool result.']);
  assert.deepEqual(failed({ steps: [{ say: 'Цюрих.', figure: 'figure-7' }, { say: ' ' }] }),
    ['step 1: there is no figure "figure-7"; use one of figure-1, figure-2.', 'step 2: "say" is empty.']);
  assert.deepEqual(failed({ steps: [{ say: 'Для 新人 есть работа.' }] }), ['step 1: words in another writing system: 新人.']);
  assert.match(failed({ steps: [{ say: 'a'.repeat(SCRIPT_LIMITS.say + 1) }] })[0], /longer than 320 characters/);
  // Steps after the sixth are left out, not failed.
  const long = checkScript({ steps: Array.from({ length: 8 }, () => ({ say: 'Цюрих.' })) }, context);
  assert.ok(long.ok && long.steps.length === SCRIPT_LIMITS.steps && long.dropped[0] === 'steps after the 6th');
});

test('follow-up questions are short and distinct, at most three; the Chat line is split off the answer', () => {
  assert.deepEqual(cleanFollowUps(['1. Who hires?', 'who hires?', 'ok', 42, 'x'.repeat(141), 'Where?', 'Which skills?', 'More?']), ['Who hires?', 'Where?', 'Which skills?']);
  assert.deepEqual(cleanFollowUps('not a list'), []);
  assert.deepEqual(splitFollowUps('In Zürich, **274** jobs.\n\n>> Who hires there? | Which skills?\n'),
    { answer: 'In Zürich, **274** jobs.', followUps: ['Who hires there?', 'Which skills?'] });
  assert.deepEqual(splitFollowUps('In Zürich, **274** jobs.'), { answer: 'In Zürich, **274** jobs.', followUps: [] });
  assert.deepEqual(splitFollowUps('>> Only questions?'), { answer: '', followUps: ['Only questions?'] });
  // While the answer streams, the follow-up line is hidden as soon as it starts.
  assert.equal(shownDraft('In Zürich, **274** jobs.\n>'), 'In Zürich, **274** jobs.');
  assert.equal(shownDraft('In Zürich, **274** jobs.\n>> Who hi'), 'In Zürich, **274** jobs.');
  assert.equal(shownDraft('A > B is fine.'), 'A > B is fine.');
});
