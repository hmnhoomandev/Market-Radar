// AI Radar tells the model the language of the question when it is clear (docs/radar-plan.md E15).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemPrompt } from '../lib/radar/engine';
import { questionLanguage } from '../lib/radar/language';
import { emptyFilter } from '../lib/metrics/filter';

test('the language of a question is guessed from its words and letters', () => {
  const cases: [string, string | null][] = [
    ['Welche Arbeitgeber stellen in Zürich Einsteiger ein?', 'German'],
    ['Welche Programmiersprachen verlangen Einsteigerjobs am häufigsten?', 'German'],
    ['Erzähl mir von dieser Auswahl: Was fällt auf?', 'German'],
    ['Which cantons have the most jobs for our learners?', 'English'],
    ['Tell me about this selection: what stands out?', 'English'],
    ['Parle-moi de cette sélection : qu’est-ce qui ressort ?', 'French'],
    ['Combien d’emplois sont ouverts aux débutants à Genève ?', 'French'],
    ['Raccontami di questa selezione: cosa emerge?', 'Italian'],
    ['Quali sono le competenze più richieste?', 'Italian'],
    ['Какие навыки растут в последние месяцы?', 'Russian'],
    ['Які навички зростають?', 'Ukrainian'],
    ['ما هي المهارات المطلوبة؟', 'Arabic'],
    ['Python?', null],
    ['SQL in Zürich', null],
  ];
  for (const [question, language] of cases) assert.equal(questionLanguage(question), language, question);
});

test('the prompt names the language when it is known, and keeps the general rule', () => {
  const page = { path: '/', name: 'the Overview', filter: emptyFilter(), selection: 'All IT jobs', tools: {} };
  const source = { source: 'demo', asOf: '2026-12-09', label: 'Demo data' };
  const german = systemPrompt({ kind: 'demo', source, jobs: 900, page, language: 'German' });
  assert.match(german, /The user's last message is in German: write the whole answer and the follow-up questions in German\./);
  assert.match(german, /Reply in the language of the user's last message/);
  assert.match(systemPrompt({ kind: 'demo', source, jobs: 900, page, mode: 'tour', language: 'Russian' }), /the steps and the follow-up questions in Russian/);
  assert.doesNotMatch(systemPrompt({ kind: 'demo', source, jobs: 900, page }), /The user's last message is in/);
});
