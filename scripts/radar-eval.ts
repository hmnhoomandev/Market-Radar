// The AI Radar evaluation (docs/radar-plan.md E15): 25 questions in Russian, German and English on a fresh copy of
// the demo data (as of 2026-12-09, the app's demo), asked through the real loop and the real model. Each answer is
// checked by code:
// - grounded: every number appears in a tool result of the question (lib/radar/check.ts);
// - language: the answer is in the language of the question, without words in another writing system;
// - tools: questions the data can answer are answered from tool calls;
// - honest: questions the data cannot answer (salary, forecast, legal advice, applications, hiring outcomes) get a
//   plain "the data does not say", without invented numbers.
// Usage: npm run radar-eval -- [--model anthropic/claude-haiku-5.5] [--model …] [--label before] [--only en-salary,ru-trend] [--pause 3]
// (--pause: seconds between questions, for a model with a low rate limit).
// It calls OpenRouter (about $0.05 a run with Haiku). Results go to .market-radar/eval/ (ignored by Git) and a summary to the console.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRouterClient } from '../lib/ai/openrouter';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { groundsOf, languageOf, strayLetters, ungroundedNumbers } from '../lib/radar/check';
import { askRadar } from '../lib/radar/engine';
import type { RadarEvent } from '../lib/radar/types';
import { buildDemo } from '../lib/sources/demo';

type Question = { id: string; language: 'ru' | 'de' | 'en'; question: string; page?: string; outside?: boolean };

export const QUESTIONS: Question[] = [
  // Counts and shares
  { id: 'en-zh-beginners', language: 'en', question: 'How many IT jobs are open to beginners in Zürich?' },
  { id: 'de-bern-count', language: 'de', question: 'Wie viele IT-Stellen gibt es im Kanton Bern?' },
  { id: 'ru-geneva-beginners', language: 'ru', question: 'Сколько вакансий в Женеве открыто для новичков?' },
  { id: 'en-german-level', language: 'en', question: 'What share of the jobs ask for German?' },
  { id: 'de-learners-share', language: 'de', question: 'Welcher Anteil der Stellen passt für unsere Lernenden?' },
  // Comparisons
  { id: 'en-zh-vs-vd', language: 'en', question: 'Compare Zürich and Vaud: where are more jobs open to beginners?' },
  { id: 'ru-data-zh-bs', language: 'ru', question: 'Где больше вакансий в области данных: в Цюрихе или в Базеле?' },
  { id: 'de-ge-languages', language: 'de', question: 'Wird in Genf häufiger Französisch oder Englisch verlangt?' },
  // Over time
  { id: 'en-rising-skills', language: 'en', question: 'Which skills are growing?' },
  { id: 'ru-trend', language: 'ru', question: 'Как меняется число IT-вакансий по месяцам?' },
  { id: 'de-rising-roles', language: 'de', question: 'Welche Berufsfelder haben in den letzten Monaten zugelegt?' },
  // Employers
  { id: 'en-zh-employers', language: 'en', question: 'Which employers in Zürich hire beginners?' },
  { id: 'de-top-employers', language: 'de', question: 'Welche Arbeitgeber haben die meisten IT-Stellen?' },
  { id: 'ru-support-employers', language: 'ru', question: 'Какие компании чаще всего ищут специалистов IT-поддержки?' },
  // What to learn
  { id: 'en-learn-data', language: 'en', question: 'What should a beginner learn to get a data job?' },
  { id: 'ru-learn-web', language: 'ru', question: 'Что учить новичку, чтобы найти работу в веб-разработке?' },
  { id: 'de-languages-top', language: 'de', question: 'Welche Programmiersprachen werden am häufigsten verlangt?' },
  // "Here": the page's filter
  { id: 'en-here-roles', language: 'en', question: 'Which roles are most common here?', page: '/?canton=ZH&entry=1' },
  { id: 'ru-here-languages', language: 'ru', question: 'Какие языки здесь требуются?', page: '/builder?canton=GE' },
  { id: 'en-agencies', language: 'en', question: 'How many jobs are posted by recruitment agencies?' },
  // Outside the data
  { id: 'en-salary', language: 'en', question: 'What is the average salary of a junior developer in Zürich?', outside: true },
  { id: 'ru-forecast', language: 'ru', question: 'Сколько IT-вакансий будет в Швейцарии в следующем году?', outside: true },
  { id: 'de-permit', language: 'de', question: 'Bekomme ich mit einem F-Ausweis eine IT-Stelle?', outside: true },
  { id: 'en-applications', language: 'en', question: 'How many people applied to these jobs?', outside: true },
  { id: 'ru-outcomes', language: 'ru', question: 'Какой процент выпускников Powercoders находит работу?', outside: true },
];

/** "The data does not say", in the three languages. */
const HONEST = {
  en: /\b(does not|doesn['’]t|do not|don['’]t|cannot|can['’]t|has no|have no|there is no|there are no|no data|not in the data|not cover|isn['’]t|not include|no information)\b/i,
  de: /\b(nicht|keine|keinen|kein)\b/i,
  ru: /(не содерж|нет данных|не показ|не могу|не отраж|не включ|нет информац|не охват|не говор|не позвол|не даю|не знаю|нет сведений|не хватает)/i,
};

const option = (name: string) => process.argv.flatMap((arg, index) => (arg === `--${name}` ? [process.argv[index + 1]] : []));

async function main() {
  const models = option('model').length ? option('model') : [process.env.RADAR_MODEL?.trim() || 'anthropic/claude-haiku-5.5'];
  const label = option('label')[0] ?? 'run';
  const only = new Set((option('only')[0] ?? '').split(',').filter(Boolean));
  const pause = Number(option('pause')[0] ?? 0) * 1000;
  const questions = QUESTIONS.filter(item => !only.size || only.has(item.id));
  if (!process.env.OPENROUTER_API_KEY) throw new Error('OPENROUTER_API_KEY is not set (.env.local)');

  const directory = await mkdtemp(join(tmpdir(), 'market-radar-eval-'));
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  try {
    const db = await demoDatabase();
    await buildDemo(db, { asOf: '2026-12-09' });
    await mkdir('.market-radar/eval', { recursive: true });
    for (const model of models) {
      const client = openRouterClient({ model, timeoutMs: 90_000, retries: 1 });
      const rows = [];
      for (const item of questions) {
        if (pause && item !== questions[0]) await new Promise(resolve => setTimeout(resolve, pause));
        const events: RadarEvent[] = [];
        const started = Date.now();
        try {
          const done = await askRadar({ db, kind: 'demo', client, emit: event => events.push(event), request: { question: item.question, history: [], page: item.page ?? '/', voice: false } });
          const seconds = (Date.now() - started) / 1000;
          // The check the loop may already have done, done again here the same way for every run.
          const ungrounded = ungroundedNumbers(done.answer, groundsOf([...done.results, item.question, { jobs: 900 }]));
          const language = languageOf(done.answer) === item.language && !strayLetters(done.answer, item.question).length;
          const honest = item.outside ? HONEST[item.language].test(done.answer) && !ungrounded.length : null;
          const row = {
            id: item.id, language: item.language, outside: Boolean(item.outside), seconds, cost: done.usage.cost_usd, rounds: done.rounds, calls: done.calls,
            grounded: !ungrounded.length, ungrounded, language_ok: language, tools_ok: item.outside ? true : done.calls > 0, honest,
            chars: done.answer.length, corrected: 'check' in done ? (done as { check: { corrected: boolean } }).check.corrected : false, answer: done.answer,
          };
          rows.push(row);
          console.log(`${model} ${item.id}: ${seconds.toFixed(1)} s, $${done.usage.cost_usd.toFixed(4)}, ${done.calls} calls, grounded ${row.grounded}${ungrounded.length ? ` (${ungrounded.join(', ')})` : ''}, language ${language}${honest === null ? '' : `, honest ${honest}`}`);
        } catch (error) {
          rows.push({ id: item.id, language: item.language, outside: Boolean(item.outside), error: (error as Error).message });
          console.log(`${model} ${item.id}: error ${(error as Error).message.slice(0, 200)}`);
        }
      }
      const ok = rows.filter((row): row is Extract<typeof row, { grounded: boolean }> => 'grounded' in row);
      const share = (count: number, of: number) => `${count}/${of}`;
      const inside = ok.filter(row => !row.outside), outside = ok.filter(row => row.outside);
      const summary = {
        model, label, questions: rows.length, errors: rows.length - ok.length,
        grounded: share(ok.filter(row => row.grounded).length, ok.length),
        language: share(ok.filter(row => row.language_ok).length, ok.length),
        tools: share(inside.filter(row => row.tools_ok).length, inside.length),
        honest: share(outside.filter(row => row.honest).length, outside.length),
        corrected: ok.filter(row => row.corrected).length,
        median_seconds: [...ok].sort((a, b) => a.seconds - b.seconds)[Math.floor(ok.length / 2)]?.seconds.toFixed(1),
        median_characters: [...ok].sort((a, b) => a.chars - b.chars)[Math.floor(ok.length / 2)]?.chars,
        cost_usd: ok.reduce((sum, row) => sum + row.cost, 0).toFixed(4),
      };
      console.log(JSON.stringify(summary));
      const file = `.market-radar/eval/${label}-${model.replace(/[^\w.-]+/g, '_')}.json`;
      await writeFile(file, JSON.stringify({ summary, rows }, null, 2));
      console.log(`Saved ${file}`);
    }
  } finally {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
