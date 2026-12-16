// Loading a portion of the downloaded Headcount Labs postings (docs/headcountlabs-plan.md §3.1) through the same gate,
// rules and star schema as every other source, and what the data of this source looks like. Changed postings that are
// already loaded come along with every portion: they cost nothing.

import { refreshStatistics, type Connection } from '../data/db';
import { readPlaceLookup } from '../sources/csv/lookup';
import { adaptHeadcount, HEADCOUNT_NAME, HEADCOUNT_SOURCE } from '../sources/headcountlabs/adapter';
import { ASSUMED_COST_PER_TEXT } from './enrich';
import { ingestJobs, previewJobs, type GenericOptions } from './load-generic';
import { seedMarks } from './marks';

export const TRIAL_PORTION = 300;

/** A posting that waits: usable, never loaded, and its employer not marked. */
const waiting = `i.source = $1 AND i.loaded_hash IS NULL AND i.job_hash IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM radar_employer_marks m WHERE m.name_norm = i.company_norm AND m.active)`;
const changed = 'i.source = $1 AND i.job_hash IS NOT NULL AND i.loaded_hash IS NOT NULL AND i.loaded_hash <> i.job_hash';

export type InboxSummary = { downloaded: number; waiting: number; changed: number; marked: number; unusable: number; closed: number; loaded: number };

export async function inboxSummary(db: Connection): Promise<InboxSummary> {
  return (await db.query<InboxSummary>(
    `SELECT count(*)::int AS downloaded,
       count(*) FILTER (WHERE ${waiting})::int AS waiting,
       count(*) FILTER (WHERE ${changed})::int AS changed,
       count(*) FILTER (WHERE i.loaded_hash IS NULL AND EXISTS (SELECT 1 FROM radar_employer_marks m WHERE m.name_norm = i.company_norm AND m.active))::int AS marked,
       count(*) FILTER (WHERE i.job_hash IS NULL)::int AS unusable,
       count(*) FILTER (WHERE NOT i.open)::int AS closed,
       count(*) FILTER (WHERE i.loaded_hash IS NOT NULL)::int AS loaded
     FROM radar_source_inbox i WHERE i.source = $1`, [HEADCOUNT_SOURCE])).rows[0];
}

/**
 * The next `size` waiting postings, plus the loaded ones that changed. The order is a hash of the id: a portion looks
 * like the whole, and the next one goes on where it stopped.
 */
async function portion(db: Connection, size: number) {
  if (!Number.isInteger(size) || size < 0) throw new Error('The portion must be a whole number of 0 or more.');
  const rows = (await db.query<{ external_id: string; payload: unknown; job_hash: string }>(
    `(SELECT i.external_id, i.payload, i.job_hash FROM radar_source_inbox i WHERE ${changed})
     UNION ALL
     (SELECT i.external_id, i.payload, i.job_hash FROM radar_source_inbox i WHERE ${waiting} ORDER BY md5(i.external_id), i.external_id LIMIT $2)`,
    [HEADCOUNT_SOURCE, size])).rows;
  if (!rows.length) throw new Error('No downloaded posting waits to be loaded.');
  const adapted = adaptHeadcount(rows.map(row => row.payload), { lookup: await readPlaceLookup(db) });
  const options: GenericOptions = {
    input: `headcountlabs-portion-of-${rows.length}`, openingDuplicates: true, profile: { name: HEADCOUNT_NAME, kind: 'api', itOnly: false },
  };
  return { rows, adapted, options };
}

/** What loading a portion would do, without doing it, and about what reading its new texts costs. */
export async function previewPortion(db: Connection, size: number) {
  await seedMarks(db);
  const { rows, adapted, options } = await portion(db, size);
  const { report, warnings } = await previewJobs(db, HEADCOUNT_SOURCE, adapted, options);
  const texts = new Set(adapted.jobs.filter(item => item.job.text).map(item => item.job.text)).size;
  const share = adapted.jobs.length ? texts / adapted.jobs.length : 0;
  const perText = Number((await db.query<{ average: string | null }>(
    'SELECT avg(cost_usd) AS average FROM radar_enrichments WHERE valid AND cost_usd IS NOT NULL')).rows[0].average ?? ASSUMED_COST_PER_TEXT);
  return { size: rows.length, report, warnings, estimatedUsd: (report.new + report.to_check) * share * perText };
}

/** Loads a portion and marks it as loaded; returns how many jobs are new. */
export async function loadPortion(db: Connection, size: number) {
  await seedMarks(db);
  const { rows, adapted, options } = await portion(db, size);
  const result = await ingestJobs(db, HEADCOUNT_SOURCE, adapted, options);
  // Marked as loaded only after the load: a load that fails leaves them waiting.
  await db.query(
    `UPDATE radar_source_inbox i SET loaded_hash = t.job_hash FROM jsonb_to_recordset($2::jsonb) AS t(external_id text, job_hash text)
     WHERE i.source = $1 AND i.external_id = t.external_id`,
    [HEADCOUNT_SOURCE, JSON.stringify(rows.map(row => ({ external_id: row.external_id, job_hash: row.job_hash })))]);
  await refreshStatistics(db);
  return result.report.intake.new + result.report.intake.to_check;
}

export type SourceQuality = {
  jobs: number; counted: number; text: number; published: number; place: number; level: number; language: number;
  repeated: number; not_it: number; closed: number; linked: number; left_out: { reason: string; jobs: number }[];
};

/** What the stored data of a source looks like, for a person deciding whether to load more. */
export async function sourceQuality(db: Connection, source: string): Promise<SourceQuality> {
  const row = (await db.query<Omit<SourceQuality, 'linked' | 'left_out'>>(
    `SELECT count(*)::int AS jobs,
       count(*) FILTER (WHERE NOT deleted AND duplicate_of IS NULL AND is_it AND excluded_reason IS NULL)::int AS counted,
       count(*) FILTER (WHERE text_clean IS NOT NULL)::int AS text,
       count(*) FILTER (WHERE NOT date_estimated)::int AS published,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM radar_job_locations l WHERE l.job_id = j.id))::int AS place,
       count(*) FILTER (WHERE seniority IS NOT NULL)::int AS level,
       count(*) FILTER (WHERE posting_language IS NOT NULL)::int AS language,
       count(*) FILTER (WHERE duplicate_of IS NOT NULL)::int AS repeated,
       count(*) FILTER (WHERE NOT is_it AND EXISTS (SELECT 1 FROM radar_enrichments e WHERE e.text_hash = j.text_hash AND e.valid))::int AS not_it,
       count(*) FILTER (WHERE closed_at IS NOT NULL)::int AS closed
     FROM radar_jobs j WHERE source = $1`, [source])).rows[0];
  const linked = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_job_links WHERE source = $1 AND outcome = 'linked'", [source])).rows[0].n;
  const leftOut = (await db.query<{ reason: string; jobs: number }>(
    'SELECT excluded_reason AS reason, count(*)::int AS jobs FROM radar_jobs WHERE source = $1 AND excluded_reason IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1', [source])).rows;
  return { ...row, linked, left_out: leftOut };
}
