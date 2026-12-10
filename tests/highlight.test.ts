// Marking quotes in a posting text (docs/insights-plan.md I9). Invented example texts only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { highlight } from '../lib/metrics/highlight';

const marked = (text: string, quotes: { quote: string; label: string }[]) =>
  highlight(text, quotes).filter(segment => segment.labels.length).map(segment => [segment.text, segment.labels.join('+')]);

test('quotes are found as the checker finds them, and the text stays whole', () => {
  const text = 'Wir suchen eine:n Python-Entwickler:in (80–100%).\nGute Deutschkenntnisse (B2) und JavaScript.';
  const quotes = [
    { quote: 'python entwickler', label: 'Python' },
    { quote: 'Java', label: 'Java' },
    { quote: 'JavaScript', label: 'JavaScript' },
    { quote: 'gute deutschkenntnisse ... B2', label: 'German B2' },
    { quote: 'not in the text', label: 'Nothing' },
  ];
  assert.deepEqual(marked(text, quotes), [
    ['Python-Entwickler', 'Python'],
    ['Gute Deutschkenntnisse', 'German B2'],
    ['B2', 'German B2'],
    ['JavaScript', 'JavaScript'],
  ], 'whole words only: Java is not marked inside JavaScript; a quote with "..." is marked in parts');
  assert.equal(highlight(text, quotes).map(segment => segment.text).join(''), text);
});

test('overlapping quotes become one mark naming both values', () => {
  assert.deepEqual(marked('Erfahrung mit Azure DevOps Pipelines', [
    { quote: 'Azure DevOps', label: 'Azure DevOps' },
    { quote: 'DevOps Pipelines', label: 'CI/CD' },
  ]), [['Azure DevOps Pipelines', 'Azure DevOps+CI/CD']]);
  assert.deepEqual(marked('Café-Système für Grüße', [{ quote: 'cafe systeme', label: 'x' }, { quote: 'GRUESSE', label: 'y' }]),
    [['Café-Système', 'x']], 'accents are ignored; ß is ss, but ü is not ue');
});
