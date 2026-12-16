// Accuracy from the spot check (docs/mvp-plan.md step 7): npm run evaluate
// Per field, for x28 and the AI as reviewed on /review, then every model with stored answers scored on the same
// truth. Records an `evaluate` run; /quality shows the same numbers live.
// Needs a database: DATABASE_URL, or LOCAL_DATABASE=1 for the embedded one (stop `next dev` first).

import { closeDatabase, database } from '../lib/data/db';
import { evaluateSpotChecks, type ListScore, type ValueScore } from '../lib/pipeline/evaluate';
import { finishRun, startRun } from '../lib/pipeline/runs';

const percent = (value: number | null) => (value === null ? '–' : `${Math.round(100 * value)}%`);
const value = (score: ValueScore | null) => (score ? `${percent(score.accuracy)} (${score.right}/${score.right + score.wrong + score.missed})` : 'n/a');
const list = (score: ListScore) => `P ${percent(score.precision)} R ${percent(score.recall)} (${score.right} right, ${score.wrong} wrong, ${score.missed} missed)`;

async function main() {
  const db = await database();
  const runId = await startRun(db, 'evaluate', 'x28');
  try {
    const result = await evaluateSpotChecks(db);
    if (!result.reviewed_jobs) {
      console.log('No spot checks yet: check postings on /review first.');
    } else {
      console.log(`${result.reviewed_jobs} postings checked by ${result.reviewers.length} reviewer(s); applied model ${result.applied_model ?? 'none'}`);
      console.table(result.values.map(row => ({ field: row.field, source: value(row.source), ai: value(row.ai) })));
      console.table(result.lists.map(row => ({ field: row.field, source: list(row.source), ai: list(row.ai) })));
      if (result.models.length) {
        console.log('Models scored on the same truth (unjudged: items the reviewer did not see):');
        console.table(result.models.map(model => ({
          model: model.model, jobs: model.jobs,
          ...Object.fromEntries(Object.entries(model.values).map(([field, score]) => [field, percent(score.accuracy)])),
          ...Object.fromEntries(Object.entries(model.lists).map(([field, score]) => [field, `P ${percent(score.precision)} R ${percent(score.recall)}${score.unjudged ? ` +${score.unjudged}?` : ''}`])),
        })));
      }
    }
    await finishRun(db, runId, 'ok', result);
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}

// Close first, then set the failure code: PGlite writes process.exitCode itself while it runs and when it closes.
main()
  .finally(() => closeDatabase())
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
