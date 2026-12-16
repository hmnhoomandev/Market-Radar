// The figures of the Quality tab (docs/quality-page-plan.md): how many stored jobs the market pages use and why not the
// others, how old the used ones are, how completely they are filled, and what a person can act on. Every figure here is
// read from the database; nothing describes the market itself.

import type { Connection } from '../data/db';
import { zurichDate } from './rules/flags';

const used = 'NOT j.deleted AND j.duplicate_of IS NULL AND j.is_it AND j.excluded_reason IS NULL';
/** A job with a text that no model has answered for: the next AI run reads it. */
const unread = `NOT j.deleted AND j.excluded_reason IS NULL AND j.text_hash IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM radar_enrichments e WHERE e.text_hash = j.text_hash AND e.valid)`;

export type QualitySummary = {
  stored: number;
  used: number;
  /** Each job that is not used counts under one reason only, in this order. */
  left_out: { removed: number; repeated: number; not_it: number; marked: number };
  /** The day of the latest load, YYYY-MM-DD. */
  as_of: string | null;
  year: number;
  posted_in_year: number;
  /** The used jobs posted in each month of that year. */
  months: { month: string; jobs: number }[];
  /** Shares of the used jobs with the field filled, 0 to 1; null when nothing is used. */
  completeness: { place: number; text: number; workload: number; level: number } | null;
  /** Counts of what can be acted on; `ai` includes the `unread` ones, `matches` are postings that may repeat another. */
  attention: { contradictions: number; tags: number; ai: number; unread: number; matches: number; total: number };
};

export async function qualitySummary(db: Connection): Promise<QualitySummary> {
  const counts = (await db.query<{ stored: number; used: number; removed: number; repeated: number; not_it: number; marked: number; place: number; text: number; workload: number; level: number }>(
    `SELECT count(*)::int AS stored,
       count(*) FILTER (WHERE ${used})::int AS used,
       count(*) FILTER (WHERE j.deleted)::int AS removed,
       count(*) FILTER (WHERE NOT j.deleted AND j.duplicate_of IS NOT NULL)::int AS repeated,
       count(*) FILTER (WHERE NOT j.deleted AND j.duplicate_of IS NULL AND NOT j.is_it)::int AS not_it,
       count(*) FILTER (WHERE NOT j.deleted AND j.duplicate_of IS NULL AND j.is_it AND j.excluded_reason IS NOT NULL)::int AS marked,
       count(*) FILTER (WHERE ${used} AND EXISTS (SELECT 1 FROM radar_job_locations l WHERE l.job_id = j.id))::int AS place,
       count(*) FILTER (WHERE ${used} AND j.text_clean IS NOT NULL)::int AS text,
       count(*) FILTER (WHERE ${used} AND j.workload_min IS NOT NULL)::int AS workload,
       count(*) FILTER (WHERE ${used} AND j.seniority IS NOT NULL)::int AS level
     FROM radar_jobs j`)).rows[0];

  const latest = (await db.query<{ as_of: string | null }>(
    "SELECT max(as_of) AS as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND status = 'ok'")).rows[0].as_of;
  const year = Number((latest ?? zurichDate(new Date())).slice(0, 4));
  const byMonth = new Map((await db.query<{ month: string; jobs: number }>(
    `SELECT to_char(j.created_at AT TIME ZONE 'Europe/Zurich', 'YYYY-MM') AS month, count(*)::int AS jobs
     FROM radar_jobs j WHERE ${used} GROUP BY 1`)).rows.map(row => [row.month, row.jobs]));
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${String(index + 1).padStart(2, '0')}`;
    return { month, jobs: byMonth.get(month) ?? 0 };
  });

  const attention = (await db.query<{ contradictions: number; tags: number; ai: number; unread: number; matches: number }>(
    `SELECT
       (SELECT count(DISTINCT job_id)::int FROM radar_issues WHERE status = 'open' AND kind = 'consistency') AS contradictions,
       (SELECT count(*)::int FROM radar_issues WHERE status = 'open' AND kind = 'unmapped_tag') AS tags,
       (SELECT count(*)::int FROM (
          SELECT job_id AS id FROM radar_issues WHERE status = 'open' AND kind = 'invalid_ai' AND job_id IS NOT NULL
          UNION SELECT j.id FROM radar_jobs j WHERE ${unread}) a) AS ai,
       (SELECT count(*)::int FROM radar_jobs j WHERE ${unread}) AS unread,
       (SELECT count(*)::int FROM radar_job_links WHERE outcome = 'to_check' AND resolution IS NULL) AS matches`)).rows[0];

  const share = (part: number) => part / counts.used;
  return {
    stored: counts.stored,
    used: counts.used,
    left_out: { removed: counts.removed, repeated: counts.repeated, not_it: counts.not_it, marked: counts.marked },
    as_of: latest,
    year,
    posted_in_year: months.reduce((sum, row) => sum + row.jobs, 0),
    months,
    completeness: counts.used ? { place: share(counts.place), text: share(counts.text), workload: share(counts.workload), level: share(counts.level) } : null,
    attention: { ...attention, total: attention.contradictions + attention.tags + attention.ai + attention.matches },
  };
}

/** A source whose AI values nobody has checked by eye, or null. */
export async function uncheckedSource(db: Connection) {
  return (await db.query<{ source: string }>(
    `SELECT j.source FROM radar_universe u JOIN radar_jobs j ON j.id = u.id
     WHERE EXISTS (SELECT 1 FROM radar_enrichments e WHERE e.text_hash = j.text_hash AND e.valid)
     GROUP BY j.source
     HAVING NOT EXISTS (SELECT 1 FROM radar_spot_checks s JOIN radar_jobs k ON k.id = s.job_id WHERE k.source = j.source)
     ORDER BY count(*) DESC, j.source LIMIT 1`)).rows[0]?.source ?? null;
}

export const attentionKinds = ['contradictions', 'tags', 'ai', 'matches'] as const;
export type AttentionKind = typeof attentionKinds[number];
/** One line of a list: the posting to open (none for a tag), what it is called and why it is listed. */
export type AttentionRow = { job_id: string | null; title: string; note: string };

const contradiction = (field: string | null, detail: Record<string, unknown>) =>
  field === 'entry_level' && typeof detail.experience_min_years === 'number'
    ? `entry level, but asks for ${detail.experience_min_years} years`
    : `${(field ?? 'values').replaceAll('_', ' ')} contradicts another value`;

function dropped(detail: Record<string, unknown>) {
  const errors = Array.isArray(detail.errors) ? detail.errors.map(String) : [];
  if (!errors.length) return 'an answer failed a check';
  const names = [...new Set(errors.map(error => error.split(':')[0].trim().replaceAll('_', ' ')))];
  return `${errors.length} ${errors.length === 1 ? 'value' : 'values'} dropped: ${names.join(', ')}`;
}

export async function attentionList(db: Connection, kind: AttentionKind, limit = 200): Promise<AttentionRow[]> {
  if (kind === 'matches') {
    return (await db.query<{ job_id: string | null; title: string; reason: string }>(
      `SELECT job_id, title, reason FROM radar_job_links WHERE outcome = 'to_check' AND resolution IS NULL
       ORDER BY last_seen DESC, created_at DESC LIMIT $1`, [limit])).rows
      .map(row => ({ job_id: row.job_id, title: row.title, note: row.reason }));
  }
  if (kind === 'tags') {
    return (await db.query<{ label: string | null; field: string; jobs: number | null }>(
      `SELECT detail->>'label' AS label, field, (detail->>'jobs')::int AS jobs FROM radar_issues
       WHERE status = 'open' AND kind = 'unmapped_tag' ORDER BY (detail->>'jobs')::int DESC NULLS LAST, field LIMIT $1`, [limit])).rows
      .map(row => ({ job_id: null, title: row.label ?? row.field, note: row.jobs ? `in ${row.jobs} postings` : '' }));
  }
  const issues = (await db.query<{ job_id: string; title: string; field: string | null; detail: Record<string, unknown> }>(
    `SELECT i.job_id, j.title, i.field, i.detail FROM radar_issues i JOIN radar_jobs j ON j.id = i.job_id
     WHERE i.status = 'open' AND i.kind = $1 ORDER BY j.created_at DESC, i.job_id LIMIT $2`,
    [kind === 'ai' ? 'invalid_ai' : 'consistency', limit])).rows;
  if (kind === 'contradictions') return issues.map(row => ({ job_id: row.job_id, title: row.title, note: contradiction(row.field, row.detail) }));
  const waiting = (await db.query<{ id: string; title: string }>(
    `SELECT j.id, j.title FROM radar_jobs j WHERE ${unread} ORDER BY j.created_at DESC, j.id LIMIT $1`, [limit])).rows;
  return [...waiting.map(row => ({ job_id: row.id, title: row.title, note: 'not read by AI yet' })),
    ...issues.map(row => ({ job_id: row.job_id, title: row.title, note: dropped(row.detail) }))].slice(0, limit);
}
