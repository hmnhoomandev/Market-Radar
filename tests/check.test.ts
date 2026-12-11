// The number check of AI Radar's answers (docs/radar-plan.md E15): which numbers an answer has, which of them the
// tool results back, the answer's language, and stray letters from another writing system.

import { spokenNumber } from '../lib/radar/tools';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundsOf, languageOf, numbersIn, strayLetters, uncheckedNote, ungroundedNumbers } from '../lib/radar/check';

test('numbers are read as people write them in English, German and Russian', () => {
  const read = (text: string) => numbersIn(text).map(number => [number.value, number.decimals, number.percent]);
  assert.deepEqual(read('71 of 274 jobs (25.9%)'), [[71, 0, false], [274, 0, false], [25.9, 1, true]]);
  assert.deepEqual(read('25,9 % von 1’234 Stellen, 1,234 Jobs, 12 345'), [[25.9, 1, true], [1234, 0, false], [1234, 0, false], [12, 0, false], [345, 0, false]]);
  assert.deepEqual(read('из 66 вакансий (33,3%), −2,6 п.п., +17%'), [[66, 0, false], [33.3, 1, true], [2.6, 1, false], [17, 0, true]]);
  assert.deepEqual(read('B1, Microsoft 365, M365, C#11, 2026-09, 0,125'), [[365, 0, false], [2026, 0, false], [9, 0, false], [0.125, 3, false]]);
});

test('a number is backed when a tool returned it, rounded as the app rounds, or as a share in percent', () => {
  const grounds = groundsOf([{ it_jobs: 274, open: { jobs: 71, percent: 25.9 }, share: 0.2591, label: 'Microsoft 365', series: [3.1, 9.7] }, 'How many jobs in 2026?']);
  assert.deepEqual(ungroundedNumbers('**71** of 274 (**25.9%**, about 26%), Microsoft 365, 9.7%, in 2026', grounds), []);
  assert.deepEqual(ungroundedNumbers('25.91% or 25,9 %', grounds), [], 'a share written as a percentage');
  assert.deepEqual(ungroundedNumbers('About 30% of 280 jobs, up 5.2 points', grounds), ['30%', '280', '5.2']);
  assert.deepEqual(ungroundedNumbers('Top 5 skills, 3 cantons, in 2027', grounds), [], 'small whole numbers and years are words and dates');
  assert.deepEqual(ungroundedNumbers('in 7% of jobs', grounds), ['7%'], 'a small number with a percent sign is checked');
});

test('the language of an answer, stray letters and the note', () => {
  assert.equal(languageOf('В Цюрихе **71** вакансия открыта для новичков (SQL, Python).'), 'ru');
  assert.equal(languageOf('Im Kanton Bern gibt es 75 IT-Stellen, die für Einsteiger offen sind.'), 'de');
  assert.equal(languageOf('In Zürich, 71 of the 274 IT jobs are open to beginners.'), 'en');
  assert.equal(languageOf('42'), 'other');
  assert.deepEqual(strayLetters('Для新人 в вебе и 新人 снова', 'Что учить новичку?'), ['新人']);
  assert.deepEqual(strayLetters('東京 has 5 jobs', 'Jobs in 東京?'), [], 'letters the question uses are fine');
  assert.match(uncheckedNote('В Цюрихе 999 вакансий.', ['999']), /^Проверка: число 999 не найдено в данных/);
  assert.match(uncheckedNote('There are 999 jobs and 88% of them.', ['999', '88%']), /^Check: the numbers 999, 88% could not be found/);
});

test('shares and changes are said as whole numbers; only below 1 a decimal stays', () => {
  assert.deepEqual([25.9, 7.2, 1.04, 0.96, 0.64, 0, -3.5, -0.42].map(spokenNumber), [26, 7, 1, 1, 0.6, 0, -3, -0.4]);
});
