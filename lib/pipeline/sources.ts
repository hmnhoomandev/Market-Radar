// What the data holds, per source (docs/data-pipeline-plan.md §11): how many jobs came in, from which period, how many
// were new, known, linked to another source or left out as not IT, and what needs a person's look. It describes the data,
// never the market, and shows nothing the pages for visitors do not already hold apart from the staff-only titles of
// the short records.

import type { Connection } from '../data/db';
import type { Funnel } from './intake';

/** How a source reaches us, for the "kind" line of its row. A source that is not listed is a file. */
const SOURCE_KINDS: Readonly<Record<string, { name: string; kind: string }>> = {
  x28: { name: 'x28', kind: 'file · vendor export' },
  techmap: { name: 'TechMap', kind: 'API' },
  kof: { name: 'KOF', kind: 'file' },
  demo: { name: 'Demo data', kind: 'generated' },
};
const describe = (source: string) => SOURCE_KINDS[source] ?? { name: source, kind: 'file' };

export type SourceRow = {
  source: string;
  name: string;
  kind: string;
  jobs: number;
  counted: number;
  /** Jobs of other sources that this source also sent, kept as short records. */
  linked: number;
  not_it: number;
  to_check: number;
  /** Earliest and latest created date of the jobs (YYYY-MM-DD). */
  from: string | null;
  to: string | null;
  /** Share of jobs with each field filled, 0 to 1. */
  complete: { canton: number; text: number; workload: number; level: number } | null;
  last_load: { finished_at: string | null; input: string | null; status: string; new_jobs: number | null; known: number | null } | null;
};

export type LoadRow = {
  id: string; source: string; name: string; input: string | null; finished_at: string | null; started_at: string; status: string;
  records: number | null; invalid: number | null; new_jobs: number | null; known: number | null; linked: number | null; not_it: number | null; to_check: number | null;
};

export type CheckItem = {
  source: string; title: string; company: string | null; created_at: string | null; reason: string;
  twin_source: string | null; twin_title: string | null; twin_created_at: string | null;
};

export type SourcesOverview = {
  sources: SourceRow[];
  totals: { jobs: number; counted: number; sources: number; in_several: number; to_check: number; not_it: number };
  loads: LoadRow[];
  /** The funnel of the latest successful load, with how many of its new jobs the AI has read. */
  last: { source: string; name: string; input: string | null; finished_at: string | null; funnel: Funnel | null; read_by_ai: number | null } | null;
  to_check: CheckItem[];
  not_it: CheckItem[];
};

type IngestStats = { records?: number; invalid?: number; repeated_ids?: number; intake?: Funnel; jobs?: { new?: number; updated?: number } };

const day = (value: Date | string | null) => (value ? new Date(value).toISOString().slice(0, 10) : null);
const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);

export async function sourcesOverview(db: Connection): Promise<SourcesOverview> {
  const jobRows = (await db.query<{
    source: string; jobs: number; counted: number; first: Date | null; last: Date | null;
    canton: number; text: number; workload: number; level: number;
  }>(
    `SELECT j.source, count(*)::int AS jobs,
       count(*) FILTER (WHERE NOT j.deleted AND j.duplicate_of IS NULL AND j.is_it)::int AS counted,
       min(j.created_at) AS first, max(j.created_at) AS last,
       count(*) FILTER (WHERE EXISTS (SELECT 1 FROM radar_job_locations l WHERE l.job_id = j.id))::int AS canton,
       count(*) FILTER (WHERE j.text_clean IS NOT NULL)::int AS text,
       count(*) FILTER (WHERE j.workload_min IS NOT NULL)::int AS workload,
       count(*) FILTER (WHERE j.seniority IS NOT NULL)::int AS level
     FROM radar_jobs j GROUP BY j.source`)).rows;
  const links = (await db.query<{ source: string; outcome: string; n: number }>(
    "SELECT source, outcome, count(*) FILTER (WHERE outcome <> 'to_check' OR resolution IS NULL)::int AS n FROM radar_job_links GROUP BY source, outcome")).rows;
  const runs = (await db.query<{ id: string; source: string; input: string | null; started_at: Date; finished_at: Date | null; status: string; stats: IngestStats }>(
    "SELECT id, source, input, started_at, finished_at, status, stats FROM radar_pipeline_runs WHERE kind = 'ingest' ORDER BY started_at DESC LIMIT 40")).rows;

  const known = (stats: IngestStats) => stats.intake ? stats.intake.known : stats.jobs?.updated ?? null;
  const loadOf = (run: (typeof runs)[number]): LoadRow => ({
    id: run.id, source: run.source, name: describe(run.source).name, input: run.input, started_at: iso(run.started_at)!, finished_at: iso(run.finished_at),
    status: run.status, records: run.stats.records ?? null, invalid: run.stats.invalid ?? null,
    new_jobs: run.stats.intake ? run.stats.intake.new + run.stats.intake.to_check : run.stats.jobs?.new ?? null, known: known(run.stats), linked: run.stats.intake?.linked ?? null,
    not_it: run.stats.intake?.not_it ?? null, to_check: run.stats.intake?.to_check ?? null,
  });
  const loads = runs.map(loadOf);

  const names = [...new Set([...jobRows.map(row => row.source), ...links.map(row => row.source), ...runs.map(run => run.source)])].sort();
  const sources = names.map((source): SourceRow => {
    const row = jobRows.find(item => item.source === source);
    const linked = (outcome: string) => links.find(item => item.source === source && item.outcome === outcome)?.n ?? 0;
    const last = loads.find(load => load.source === source && load.status === 'ok');
    return {
      source, ...describe(source), jobs: row?.jobs ?? 0, counted: row?.counted ?? 0,
      linked: linked('linked'), not_it: linked('not_it'), to_check: linked('to_check'),
      from: day(row?.first ?? null), to: day(row?.last ?? null),
      complete: row && row.jobs ? { canton: row.canton / row.jobs, text: row.text / row.jobs, workload: row.workload / row.jobs, level: row.level / row.jobs } : null,
      last_load: last ? { finished_at: last.finished_at, input: last.input, status: last.status, new_jobs: last.new_jobs, known: last.known } : null,
    };
  });

  const inSeveral = (await db.query<{ n: number }>(
    "SELECT count(DISTINCT job_id)::int AS n FROM radar_job_links WHERE outcome = 'linked' AND job_id IS NOT NULL")).rows[0].n;
  const lastRun = runs.find(run => run.status === 'ok');
  let readByAi: number | null = null;
  if (lastRun) {
    readByAi = (await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM radar_jobs j WHERE j.run_id = $1
         AND EXISTS (SELECT 1 FROM radar_enrichments e WHERE e.text_hash = j.text_hash AND e.valid)`, [lastRun.id])).rows[0].n;
  }

  const items = async (outcome: 'to_check' | 'not_it', limit: number) => (await db.query<{
    source: string; title: string; company_name: string | null; created_at: Date | null; reason: string;
    twin_source: string | null; twin_title: string | null; twin_created_at: Date | null;
  }>(
    `SELECT l.source, l.title, l.company_name, l.created_at, l.reason, t.source AS twin_source, t.title AS twin_title, t.created_at AS twin_created_at
     FROM radar_job_links l LEFT JOIN radar_jobs t ON t.id = l.twin_id
     WHERE l.outcome = $1 AND l.resolution IS NULL ORDER BY l.last_seen DESC, l.created_at DESC LIMIT $2`, [outcome, limit])).rows.map((row): CheckItem => ({
    source: row.source, title: row.title, company: row.company_name, created_at: iso(row.created_at), reason: row.reason,
    twin_source: row.twin_source, twin_title: row.twin_title, twin_created_at: iso(row.twin_created_at),
  }));

  return {
    sources,
    totals: {
      jobs: sources.reduce((sum, row) => sum + row.jobs, 0), counted: sources.reduce((sum, row) => sum + row.counted, 0), sources: sources.filter(row => row.jobs > 0).length,
      in_several: inSeveral, to_check: sources.reduce((sum, row) => sum + row.to_check, 0), not_it: sources.reduce((sum, row) => sum + row.not_it, 0),
    },
    loads: loads.slice(0, 8),
    last: lastRun ? { source: lastRun.source, name: describe(lastRun.source).name, input: lastRun.input, finished_at: iso(lastRun.finished_at), funnel: lastRun.stats.intake ?? null, read_by_ai: readByAi } : null,
    to_check: await items('to_check', 8),
    not_it: await items('not_it', 8),
  };
}
