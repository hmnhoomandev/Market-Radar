// Bookkeeping for radar_pipeline_runs: every sync, ingest, mapping, enrichment and evaluation is one run
// with its stats and warnings, shown on /quality.

import { randomUUID } from 'node:crypto';
import type { Connection } from '../data/db';
import type { PipelineRunRow } from '../domain/model';
import type { RunKind, RunStatus } from '../domain/vocabulary';

/** A run still marked running after this long is treated as abandoned (the process stopped). */
export const STALE_RUN_MS = 3 * 60 * 60 * 1000;

export async function startRun(db: Connection, kind: RunKind, source: string, input?: string, asOf?: string) {
  const id = randomUUID();
  await db.query('INSERT INTO radar_pipeline_runs(id,kind,source,input,as_of) VALUES($1,$2,$3,$4,$5)',
    [id, kind, source, input ?? null, asOf ?? null]);
  return id;
}

export async function finishRun(db: Connection, id: string, status: Exclude<RunStatus, 'running'>,
  stats: Record<string, unknown>, warnings: unknown[] = []) {
  await db.query('UPDATE radar_pipeline_runs SET status=$2, finished_at=now(), stats=$3, warnings=$4 WHERE id=$1',
    [id, status, JSON.stringify(stats), JSON.stringify(warnings)]);
}

/** The run of this kind and source that is still running and not abandoned, if any. */
export async function activeRun(db: Connection, kind: RunKind, source: string) {
  const { rows } = await db.query<PipelineRunRow>(
    `SELECT * FROM radar_pipeline_runs WHERE kind=$1 AND source=$2 AND status='running'
       AND started_at > now() - ($3 || ' milliseconds')::interval ORDER BY started_at DESC LIMIT 1`,
    [kind, source, String(STALE_RUN_MS)]);
  return rows[0] ?? null;
}

export async function recentRuns(db: Connection, limit = 20) {
  const { rows } = await db.query<PipelineRunRow>('SELECT * FROM radar_pipeline_runs ORDER BY started_at DESC LIMIT $1', [limit]);
  return rows.map(row => ({
    ...row,
    abandoned: row.status === 'running' && Date.now() - new Date(row.started_at).getTime() > STALE_RUN_MS,
  }));
}
