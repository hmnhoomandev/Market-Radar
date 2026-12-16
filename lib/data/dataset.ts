// Which data a request sees (docs/architecture.md, R3): signed-in staff get the real database; guests the second
// database, which holds the public copy of the Headcount Labs jobs (lib/data/public-copy.ts), or generated demo
// postings while there is nothing to copy. Only the session decides; no URL parameter can switch it. Cached per
// request, so the layout and the page share one answer.

import { cache } from 'react';
import { staffSession } from '../auth/session';
import { database, databaseEnabled, demoDatabase, type Connection } from './db';
import { loadSnapshot, publicCopy } from './public-copy';
import { ensureDemo } from '../sources/demo';
import type { StaffRole } from '../auth/staff';

/** real: everything, for staff; open: the public copy, for guests; demo: generated postings, when there is no copy. */
export type DatasetKind = 'real' | 'open' | 'demo';
export type Dataset = {
  kind: DatasetKind;
  /** null when that database is not configured. */
  db: Connection | null;
  staff: { id: string; role: StaffRole } | null;
};

export const currentDataset = cache(async (): Promise<Dataset> => {
  const staff = await staffSession();
  if (staff) return { kind: 'real', db: databaseEnabled() ? await database() : null, staff };
  return { ...await openGuest(), staff: null };
});

/** The guests' database; null (and a log line) when it cannot be opened, so guests see a notice. */
export async function openGuest(): Promise<{ kind: DatasetKind; db: Connection | null }> {
  try {
    const db = await demoDatabase();
    // Public hosts can pin a reviewed release independently of staff imports.
    if (process.env.RADAR_PUBLIC_SNAPSHOT === '1') {
      await loadSnapshot(db);
      return { kind: 'open', db };
    }
    if (databaseEnabled() && await publicCopy(database, db)) return { kind: 'open', db };
    await ensureDemo(db);
    return { kind: 'demo', db };
  } catch (error) {
    console.error('Guest database unavailable:', error);
    return { kind: 'demo', db: null };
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
