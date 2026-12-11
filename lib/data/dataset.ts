// Which data a request sees (docs/restructure-plan.md R3): signed-in staff get the real database, guests the
// demo database. Only the session decides; no URL parameter can switch it, so a guest request never opens
// the real database. Cached per request, so the layout and the page share one answer.

import { cache } from 'react';
import { staffSession } from '../auth/session';
import { database, databaseEnabled, demoDatabase, type Connection } from './db';
import { ensureDemo } from '../sources/demo';
import type { StaffRole } from '../auth/staff';

export type DatasetKind = 'real' | 'demo';
export type Dataset = {
  kind: DatasetKind;
  /** null when that database is not configured. */
  db: Connection | null;
  staff: { id: string; role: StaffRole } | null;
};

export const currentDataset = cache(async (): Promise<Dataset> => {
  const staff = await staffSession();
  if (staff) return { kind: 'real', db: databaseEnabled() ? await database() : null, staff };
  return { kind: 'demo', db: await openDemo(), staff: null };
});

/** The demo database, filled on first use; null (and a log line) when it cannot be opened, so guests see a notice. */
export async function openDemo() {
  try {
    const db = await demoDatabase();
    await ensureDemo(db);
    return db;
  } catch (error) {
    console.error('Demo database unavailable:', error);
    return null;
  }
}

/** What the data banner says: the source, how many IT postings and the as-of date. */
export const datasetSummary = cache(async () => {
  const { kind, db } = await currentDataset();
  if (!db) return { kind, jobs: null, asOf: null };
  const row = (await db.query<{ jobs: number; as_of: string | null }>(`SELECT (SELECT count(*)::int FROM radar_universe) AS jobs,
    (SELECT max(as_of) FROM radar_pipeline_runs WHERE kind = 'ingest' AND status = 'ok') AS as_of`)).rows[0];
  return { kind, jobs: row.jobs, asOf: row.as_of };
});
