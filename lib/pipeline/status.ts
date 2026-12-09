// What the x28 layer of the star holds right now: exclusions with their reasons, quality flags, agencies and
// the entry-level split (docs/metrics.md §3). Shared by the ingest report and /quality.

import type { Connection } from '../db';

export type JobSummary = {
  jobs: number;
  universe: number;
  excluded: { deleted: number; duplicate: number; non_it: number };
  duplicate_groups: number;
  flags: { stale: number; multi_region: number; no_location: number; language_unknown: number };
  via_agency: { total: number; x28_flag: number; agency_list: number; phrase: number };
  entry_level: { yes: number; no: number; unknown: number };
  is_it_by_rule: number;
  with_occupation: number;
  open_issues: number;
  as_of: string | null;
};

export async function jobSummary(db: Connection, source = 'x28'): Promise<JobSummary> {
  const row = (await db.query<Record<string, number>>(
    `SELECT count(*)::int AS jobs,
       count(*) FILTER (WHERE NOT deleted AND duplicate_of IS NULL AND is_it)::int AS universe,
       count(*) FILTER (WHERE deleted)::int AS deleted,
       count(*) FILTER (WHERE duplicate_of IS NOT NULL)::int AS duplicate,
       count(*) FILTER (WHERE NOT is_it)::int AS non_it,
       count(DISTINCT duplicate_of)::int AS duplicate_groups,
       count(*) FILTER (WHERE 'stale' = ANY(quality_flags))::int AS stale,
       count(*) FILTER (WHERE 'multi_region' = ANY(quality_flags))::int AS multi_region,
       count(*) FILTER (WHERE 'no_location' = ANY(quality_flags))::int AS no_location,
       count(*) FILTER (WHERE 'language_unknown' = ANY(quality_flags))::int AS language_unknown,
       count(*) FILTER (WHERE via_agency)::int AS via_agency,
       count(*) FILTER (WHERE agency_reason = 'x28_flag')::int AS x28_flag,
       count(*) FILTER (WHERE agency_reason = 'agency_list')::int AS agency_list,
       count(*) FILTER (WHERE agency_reason = 'phrase')::int AS phrase,
       count(*) FILTER (WHERE is_entry_level)::int AS entry_yes,
       count(*) FILTER (WHERE NOT is_entry_level)::int AS entry_no,
       count(*) FILTER (WHERE is_entry_level IS NULL)::int AS entry_unknown,
       count(*) FILTER (WHERE occupation_id IS NOT NULL)::int AS with_occupation,
       (SELECT count(*)::int FROM radar_job_fields f JOIN radar_jobs j ON j.id = f.job_id
          WHERE j.source = $1 AND f.field = 'is_it' AND f.resolved_origin = 'rule') AS is_it_by_rule,
       (SELECT count(*)::int FROM radar_issues i JOIN radar_jobs j ON j.id = i.job_id
          WHERE j.source = $1 AND i.status = 'open') AS open_issues
     FROM radar_jobs WHERE source = $1`, [source])).rows[0];
  const asOf = (await db.query<{ as_of: string | null }>(
    "SELECT max(as_of) AS as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND source = $1 AND status = 'ok'", [source])).rows[0].as_of;
  return {
    jobs: row.jobs,
    universe: row.universe,
    excluded: { deleted: row.deleted, duplicate: row.duplicate, non_it: row.non_it },
    duplicate_groups: row.duplicate_groups,
    flags: { stale: row.stale, multi_region: row.multi_region, no_location: row.no_location, language_unknown: row.language_unknown },
    via_agency: { total: row.via_agency, x28_flag: row.x28_flag, agency_list: row.agency_list, phrase: row.phrase },
    entry_level: { yes: row.entry_yes, no: row.entry_no, unknown: row.entry_unknown },
    is_it_by_rule: row.is_it_by_rule,
    with_occupation: row.with_occupation,
    open_issues: row.open_issues,
    as_of: asOf,
  };
}
