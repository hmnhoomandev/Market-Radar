// What the star holds right now, for one source or for all of them: exclusions with their reasons, quality flags, agencies and
// the entry-level split (docs/metrics.md §3). Shared by the ingest report and /quality.

import type { Connection } from '../data/db';
import { x28MappedTagTypes } from '../domain/vocabulary';
import { compareModels } from './enrich';

export type JobSummary = {
  jobs: number;
  universe: number;
  excluded: { deleted: number; duplicate: number; non_it: number; marked: number };
  duplicate_groups: number;
  flags: { stale: number; multi_region: number; no_location: number; language_unknown: number };
  via_agency: { total: number; source_flag: number; agency_list: number; phrase: number };
  entry_level: { yes: number; no: number; unknown: number };
  is_it_by_rule: number;
  with_occupation: number;
  open_issues: number;
  as_of: string | null;
};

export async function jobSummary(db: Connection, source: string | null = null): Promise<JobSummary> {
  const row = (await db.query<Record<string, number>>(
    `SELECT count(*)::int AS jobs,
       count(*) FILTER (WHERE NOT deleted AND duplicate_of IS NULL AND is_it AND excluded_reason IS NULL)::int AS universe,
       count(*) FILTER (WHERE excluded_reason IS NOT NULL)::int AS marked,
       count(*) FILTER (WHERE deleted)::int AS deleted,
       count(*) FILTER (WHERE duplicate_of IS NOT NULL)::int AS duplicate,
       count(*) FILTER (WHERE NOT is_it)::int AS non_it,
       count(DISTINCT duplicate_of)::int AS duplicate_groups,
       count(*) FILTER (WHERE 'stale' = ANY(quality_flags))::int AS stale,
       count(*) FILTER (WHERE 'multi_region' = ANY(quality_flags))::int AS multi_region,
       count(*) FILTER (WHERE 'no_location' = ANY(quality_flags))::int AS no_location,
       count(*) FILTER (WHERE 'language_unknown' = ANY(quality_flags))::int AS language_unknown,
       count(*) FILTER (WHERE via_agency)::int AS via_agency,
       count(*) FILTER (WHERE agency_reason = 'source_flag')::int AS source_flag,
       count(*) FILTER (WHERE agency_reason = 'agency_list')::int AS agency_list,
       count(*) FILTER (WHERE agency_reason = 'phrase')::int AS phrase,
       count(*) FILTER (WHERE is_entry_level)::int AS entry_yes,
       count(*) FILTER (WHERE NOT is_entry_level)::int AS entry_no,
       count(*) FILTER (WHERE is_entry_level IS NULL)::int AS entry_unknown,
       count(*) FILTER (WHERE occupation_id IS NOT NULL)::int AS with_occupation,
       (SELECT count(*)::int FROM radar_job_fields f JOIN radar_jobs j ON j.id = f.job_id
          WHERE ($1::text IS NULL OR j.source = $1) AND f.field = 'is_it' AND f.resolved_origin = 'rule') AS is_it_by_rule,
       (SELECT count(*)::int FROM radar_issues i JOIN radar_jobs j ON j.id = i.job_id
          WHERE ($1::text IS NULL OR j.source = $1) AND i.status = 'open') AS open_issues
     FROM radar_jobs WHERE ($1::text IS NULL OR source = $1)`, [source])).rows[0];
  const asOf = (await db.query<{ as_of: string | null }>(
    "SELECT max(as_of) AS as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND ($1::text IS NULL OR source = $1) AND status = 'ok'", [source])).rows[0].as_of;
  return {
    jobs: row.jobs,
    universe: row.universe,
    excluded: { deleted: row.deleted, duplicate: row.duplicate, non_it: row.non_it, marked: row.marked },
    duplicate_groups: row.duplicate_groups,
    flags: { stale: row.stale, multi_region: row.multi_region, no_location: row.no_location, language_unknown: row.language_unknown },
    via_agency: { total: row.via_agency, source_flag: row.source_flag, agency_list: row.agency_list, phrase: row.phrase },
    entry_level: { yes: row.entry_yes, no: row.entry_no, unknown: row.entry_unknown },
    is_it_by_rule: row.is_it_by_rule,
    with_occupation: row.with_occupation,
    open_issues: row.open_issues,
    as_of: asOf,
  };
}

export type TagCoverageEntry = { tag_id: string; label: string; jobs: number; concept_id: string | null; concept_label: string | null;
  method: string | null; confidence: number | null; reviewed: boolean };
export type TagTypeCoverage = {
  tag_type: string;
  distinct: number;
  occurrences: number;
  /** Tags (and their occurrences) that point to a concept. */
  mapped: number;
  mapped_occurrences: number;
  /** Tags with a row that says "no concept fits", and tags without any row yet. */
  no_match: number;
  open: number;
  reviewed: number;
  by_method: Record<string, number>;
  /** Mapped tags that nobody reviewed, by the confidence of their automatic mapping. */
  confidence: { high: number; medium: number; low: number };
  top_unmapped: TagCoverageEntry[];
  /** The most frequent mapped tags that nobody reviewed and whose confidence is below 0.8. */
  top_uncertain: TagCoverageEntry[];
};
export type TagCoverage = { types: TagTypeCoverage[]; jobs: number; jobs_with_occupation: number; jobs_with_source_skills: number; last_run: string | null };

export type TagCoverageRow = TagCoverageEntry & { tag_type: string; has_row: boolean };

/** Every mappable x28 tag of the loaded jobs with its current mapping, most frequent first. */
export async function tagCoverageRows(db: Connection) {
  return (await db.query<TagCoverageRow>(
    `WITH tags AS (
       SELECT t.tag_type, t.tag_id, min(t.label) AS label, count(*)::int AS jobs
       FROM radar_job_tags t JOIN radar_jobs j ON j.id = t.job_id
       WHERE j.source = 'x28' AND t.tag_type = ANY($1::text[]) AND t.tag_id !~ '^NOGA'
       GROUP BY t.tag_type, t.tag_id)
     SELECT t.tag_type, t.tag_id, t.label, t.jobs, m.concept_id, coalesce(o.label_en, s.label_en) AS concept_label,
            m.method, m.confidence, coalesce(m.reviewed, false) AS reviewed, (m.tag_id IS NOT NULL) AS has_row
     FROM tags t
     LEFT JOIN radar_source_tag_map m ON m.source = 'x28' AND m.tag_type = t.tag_type AND m.tag_id = t.tag_id
     LEFT JOIN radar_occupations o ON m.concept_type = 'occupation' AND o.id = m.concept_id
     LEFT JOIN radar_skills s ON m.concept_type = 'skill' AND s.id = m.concept_id
     ORDER BY t.jobs DESC, t.tag_type, t.tag_id`, [[...x28MappedTagTypes]])).rows;
}

/** How far the x28 tag map covers the loaded tags (plan step 5), per tag type and weighted by jobs. */
export async function tagCoverage(db: Connection): Promise<TagCoverage> {
  const rows = await tagCoverageRows(db);
  const types = x28MappedTagTypes.map(tag_type => {
    const tags = rows.filter(row => row.tag_type === tag_type);
    const mapped = tags.filter(row => row.concept_id);
    const automatic = mapped.filter(row => !row.reviewed);
    const by_method: Record<string, number> = {};
    for (const row of mapped) by_method[row.method!] = (by_method[row.method!] ?? 0) + 1;
    const entry = ({ tag_type: _type, has_row: _row, ...row }: TagCoverageRow): TagCoverageEntry => row;
    return {
      tag_type,
      distinct: tags.length,
      occurrences: tags.reduce((sum, row) => sum + row.jobs, 0),
      mapped: mapped.length,
      mapped_occurrences: mapped.reduce((sum, row) => sum + row.jobs, 0),
      no_match: tags.filter(row => row.has_row && !row.concept_id).length,
      open: tags.filter(row => !row.has_row).length,
      reviewed: tags.filter(row => row.reviewed).length,
      by_method,
      confidence: {
        high: automatic.filter(row => row.confidence! >= 0.8).length,
        medium: automatic.filter(row => row.confidence! >= 0.5 && row.confidence! < 0.8).length,
        low: automatic.filter(row => row.confidence! < 0.5).length,
      },
      top_unmapped: tags.filter(row => !row.concept_id).slice(0, 10).map(entry),
      top_uncertain: automatic.filter(row => row.confidence! < 0.8).slice(0, 10).map(entry),
    };
  });
  const jobs = (await db.query<{ jobs: number; with_occupation: number; with_skills: number }>(
    `SELECT count(*)::int AS jobs,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM radar_job_fields f WHERE f.job_id = j.id AND f.field = 'occupation' AND f.source_value IS NOT NULL AND f.source_value <> 'null'::jsonb))::int AS with_occupation,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM radar_job_skills k WHERE k.job_id = j.id AND k.origin = 'source'))::int AS with_skills
     FROM radar_jobs j WHERE j.source = 'x28'`)).rows[0];
  const lastRun = (await db.query<{ finished_at: string | null }>(
    "SELECT max(finished_at)::text AS finished_at FROM radar_pipeline_runs WHERE kind = 'map' AND source = 'x28' AND status = 'ok'")).rows[0].finished_at;
  return { types, jobs: jobs.jobs, jobs_with_occupation: jobs.with_occupation, jobs_with_source_skills: jobs.with_skills, last_run: lastRun };
}

export type FieldStatusCount = { field: string } & Record<'agree' | 'refined' | 'ai_only' | 'source_only' | 'conflict' | 'none', number>;
export type EnrichmentStatus = {
  applied: { model: string; finished_at: string; stats: Record<string, unknown> } | null;
  texts: number;
  comparison: Awaited<ReturnType<typeof compareModels>>;
  fields: FieldStatusCount[];
  issues: { invalid_ai: number; conflict: number; consistency: number };
  unknown_terms: { term: string; count: number }[];
};

/** The AI layer: which model's answers are applied, how the fields resolve, open issues and the model comparison. */
export async function enrichmentStatus(db: Connection): Promise<EnrichmentStatus> {
  const applied = (await db.query<{ input: string; finished_at: string; stats: Record<string, unknown> }>(
    `SELECT input, finished_at::text, stats FROM radar_pipeline_runs WHERE kind = 'enrich' AND status = 'ok'
       AND stats->'applied' IS NOT NULL AND stats->'applied' <> 'null'::jsonb ORDER BY finished_at DESC LIMIT 1`)).rows[0];
  const texts = (await db.query<{ texts: number }>(
    "SELECT count(DISTINCT text_hash)::int AS texts FROM radar_jobs WHERE NOT deleted AND text_clean IS NOT NULL")).rows[0].texts;
  const fields = (await db.query<FieldStatusCount>(
    `SELECT f.field,
       count(*) FILTER (WHERE f.status = 'agree')::int AS agree, count(*) FILTER (WHERE f.status = 'refined')::int AS refined,
       count(*) FILTER (WHERE f.status = 'ai_only')::int AS ai_only, count(*) FILTER (WHERE f.status = 'source_only')::int AS source_only,
       count(*) FILTER (WHERE f.status = 'conflict')::int AS conflict, count(*) FILTER (WHERE f.status = 'none')::int AS none
     FROM radar_job_fields f JOIN radar_jobs j ON j.id = f.job_id
     WHERE NOT j.deleted AND j.duplicate_of IS NULL GROUP BY f.field`)).rows;
  const order = ['is_it', 'role_family', 'occupation', 'entry_level', 'experience_min_years', 'education_level', 'remote', 'posting_language'];
  fields.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field));
  const issues = Object.fromEntries((await db.query<{ kind: string; n: number }>(
    `SELECT i.kind, count(*)::int AS n FROM radar_issues i JOIN radar_jobs j ON j.id = i.job_id
     WHERE NOT j.deleted AND j.duplicate_of IS NULL AND i.status = 'open' GROUP BY i.kind`)).rows.map(row => [row.kind, row.n]));
  const unknown = (await db.query<{ term: string; count: number }>(
    "SELECT term, count FROM radar_unknown_terms WHERE concept_type = 'skill' AND status = 'open' ORDER BY count DESC, term LIMIT 15")).rows;
  return {
    applied: applied ? { model: applied.input.split(' ')[0], finished_at: applied.finished_at, stats: applied.stats } : null,
    texts,
    comparison: await compareModels(db),
    fields,
    issues: { invalid_ai: issues.invalid_ai ?? 0, conflict: issues.conflict ?? 0, consistency: issues.consistency ?? 0 },
    unknown_terms: unknown,
  };
}

export type OpenIssues = {
  byKind: { kind: string; field: string | null; count: number }[];
  examples: { job_id: string | null; title: string | null; kind: string; field: string | null; detail: Record<string, unknown> }[];
};

/** Open issues by kind and field, with the latest examples (docs/metrics.md §3). */
export async function openIssues(db: Connection, limit = 15): Promise<OpenIssues> {
  const byKind = (await db.query<{ kind: string; field: string | null; count: number }>(
    // An unmapped_tag issue names its tag in `field`: those are counted in one row.
    `SELECT kind, field, count(*)::int AS count
     FROM (SELECT kind, CASE WHEN kind = 'unmapped_tag' THEN NULL ELSE field END AS field FROM radar_issues WHERE status = 'open') i
     GROUP BY kind, field ORDER BY count(*) DESC, kind, field`)).rows;
  const examples = (await db.query<OpenIssues['examples'][number]>(
    `SELECT i.job_id, j.title, i.kind, i.field, i.detail FROM radar_issues i LEFT JOIN radar_jobs j ON j.id = i.job_id
     WHERE i.status = 'open' AND i.kind <> 'unmapped_tag' ORDER BY i.created_at DESC, i.id DESC LIMIT $1`, [limit])).rows;
  return { byKind, examples };
}
