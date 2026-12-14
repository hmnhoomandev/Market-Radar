// "Read with AI" on the data page (docs/quality-page-plan.md step 6): what a run would read and cost, how far a running
// one is, and why the last one stopped. The run itself is runEnrichment (lib/pipeline/enrich.ts).

import { ENRICH_PROMPT_VERSION } from '../ai/enrich-job';
import type { Connection } from '../data/db';
import { estimateEnrichment } from './enrich';
import { activeRun } from './runs';

export async function aiState(db: Connection, model: string) {
  const estimate = await estimateEnrichment(db, model);
  const run = await activeRun(db, 'enrich', 'all');
  const running = run ? {
    started_at: new Date(run.started_at).toISOString(),
    answered: (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_enrichments WHERE run_id = $1 AND prompt_version = $2', [run.id, ENRICH_PROMPT_VERSION])).rows[0].n,
  } : null;
  const last = (await db.query<{ status: string; warnings: unknown[] }>(
    "SELECT status, warnings FROM radar_pipeline_runs WHERE kind = 'enrich' ORDER BY started_at DESC LIMIT 1")).rows[0];
  return { estimate, running, failed: last?.status === 'failed' ? String(last.warnings[0] ?? 'the run stopped') : null };
}

/** Why a run must not start, or null: the editor agreed to a number of texts, and the key must be able to pay for them. */
export function refusal(estimate: { to_read: number; estimated_usd: number }, agreed: number, remaining: number | null) {
  if (estimate.to_read === 0) return 'There is nothing left to read.';
  if (estimate.to_read > agreed) return `There are ${estimate.to_read} texts to read now, more than the ${agreed} you agreed to. Look at the cost again.`;
  if (remaining !== null && estimate.estimated_usd > remaining) return `The key has USD ${remaining.toFixed(2)} left, less than the estimate. Raise its limit first.`;
  return null;
}
