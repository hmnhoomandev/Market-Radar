// Loads the demo dataset into a database (docs/restructure-plan.md R3–R4). The demo database has the same
// schema as the real one; it gets our catalogues from config/, a few ESCO occupations and the generated
// postings, and the dashboard reads it with the same queries. It never touches the real database.

import { refreshStatistics, type Connection } from '../../data/db';
import { finishRun, startRun } from '../../pipeline/runs';
import { bulkInsert } from '../../pipeline/sql';
import { zurichDate } from '../../pipeline/rules/flags';
import { loadCatalogues, readCatalogues } from '../../taxonomy/catalogues';
import { inferSkills, SkillGraph } from '../../taxonomy/implications';
import { generateDemo } from './generate';
import { DEMO_SOURCE } from './profiles';

export { DEMO_SOURCE } from './profiles';
export type BuildOptions = { asOf?: string; jobs?: number; seed?: number; configDirectory?: string };

/**
 * Replaces the demo postings: catalogues first (without ESCO links or role-family members, which need the full
 * ESCO data), then the generated rows in one transaction with an ingest run, so the as-of date and the data
 * banner work as for x28.
 */
export async function buildDemo(db: Connection, options: BuildOptions = {}) {
  const asOf = options.asOf ?? zurichDate(new Date());
  const config = await readCatalogues(options.configDirectory);
  config.tech = config.tech.map(row => ({ ...row, esco_uri: '' }));
  config.softSkills = config.softSkills.map(row => ({ ...row, esco_uri: '' }));
  config.roleFamilyMembers = [];
  const sync = await startRun(db, 'sync', 'radar', 'config/*.csv (demo)');
  const catalogues = await loadCatalogues(db, config);
  await finishRun(db, sync, 'ok', catalogues.counts, catalogues.warnings);

  const skills = (await db.query<{ id: string; parent_id: string | null; label_en: string; kind: string }>(
    'SELECT id, parent_id, label_en, kind FROM radar_skills')).rows;
  const implications = (await db.query<{ skill_id: string; implies_skill_id: string }>('SELECT skill_id, implies_skill_id FROM radar_skill_implications')).rows;
  const data = generateDemo({ asOf, jobs: options.jobs, seed: options.seed, skillLabels: new Map(skills.map(row => [row.id, row.label_en])) });
  const known = new Set(skills.map(row => row.id));
  const unknown = [...new Set([...data.hardSkills, ...data.softSkills].map(row => row.skill_id))].filter(id => !known.has(id));
  if (unknown.length) throw new Error(`Demo profiles name skills that are not in the catalogues: ${unknown.join(', ')}`);
  const graph = new SkillGraph(skills.filter(row => row.kind === 'hard'), implications);

  const report = await db.transaction(async tx => {
    await tx.query('DELETE FROM radar_jobs WHERE source = $1', [DEMO_SOURCE]);
    await tx.query('DELETE FROM radar_companies WHERE source = $1', [DEMO_SOURCE]);
    await tx.query("DELETE FROM radar_pipeline_runs WHERE kind = 'ingest' AND source = $1", [DEMO_SOURCE]);
    const run = await startRun(tx, 'ingest', DEMO_SOURCE, 'generated', asOf);

    await bulkInsert(tx, 'radar_occupations', [['id', 'text'], ['uri', 'text'], ['label_en', 'text']], data.occupations, { conflict: ['id'], update: ['label_en'] });
    await bulkInsert(tx, 'radar_companies', [['id', 'text'], ['source', 'text'], ['source_company_id', 'text'], ['name', 'text'], ['is_agency', 'boolean'],
      ['agency_reason', 'text'], ['size_class', 'text']], data.companies);
    await bulkInsert(tx, 'radar_jobs', [['id', 'text'], ['source', 'text'], ['external_id', 'text'], ['title', 'text'], ['created_at', 'timestamptz'],
      ['first_seen', 'date'], ['last_seen', 'date'], ['company_id', 'text'], ['occupation_id', 'text'], ['role_family_id', 'text'], ['is_it', 'boolean'],
      ['is_entry_level', 'boolean'], ['posting_language', 'text'], ['workload_min', 'smallint'], ['workload_max', 'smallint'], ['remote', 'text'],
      ['experience_min_years', 'real'], ['education_level_id', 'text'], ['via_agency', 'boolean'], ['agency_reason', 'text'], ['quality_flags', 'text[]'],
      ['text_clean', 'text'], ['run_id', 'text']], data.jobs.map(job => ({ ...job, run_id: run })));
    await bulkInsert(tx, 'radar_job_locations', [['job_id', 'text'], ['canton', 'text'], ['n_locations', 'smallint'], ['is_primary', 'boolean']], data.locations);

    // Explicit skills from the "AI", then what they imply upwards, as the pipeline stores them.
    const inferred = [...Map.groupBy(data.hardSkills, row => row.job_id)].flatMap(([job_id, rows]) =>
      inferSkills(graph, rows.map(row => ({ skill_id: row.skill_id, requirement: row.requirement })))
        .map(row => ({ job_id, ...row, origin: 'inferred' })));
    await bulkInsert(tx, 'radar_job_skills', [['job_id', 'text'], ['skill_id', 'text'], ['origin', 'text'], ['requirement', 'text'], ['evidence', 'text'],
      ['inferred_from', 'text[]']], [...[...data.hardSkills, ...data.softSkills].map(row => ({ ...row, origin: 'ai' })), ...inferred]);
    await bulkInsert(tx, 'radar_job_languages', [['job_id', 'text'], ['language', 'text'], ['origin', 'text'], ['min_level', 'text'], ['requirement', 'text'],
      ['evidence', 'text']], data.languages.map(row => ({ ...row, origin: 'ai' })));
    await bulkInsert(tx, 'radar_job_fields', [['job_id', 'text'], ['field', 'text'], ['ai_value', 'jsonb'], ['ai_evidence', 'text'], ['ai_confidence', 'real'],
      ['resolved_value', 'jsonb'], ['resolved_origin', 'text'], ['status', 'text']], data.fields.map(row => {
      const present = row.ai_value !== null;
      return {
        ...row, ai_confidence: present ? 0.9 : null,
        resolved_value: row.ai_value, resolved_origin: present ? 'ai' : 'none', status: present ? 'ai_only' : 'none',
      };
    }));

    const stats = { jobs: data.jobs.length, companies: data.companies.length, occupations: data.occupations.length, skills: data.hardSkills.length + data.softSkills.length, inferred: inferred.length };
    await finishRun(tx, run, 'ok', stats);
    return { asOf, ...stats };
  });
  await refreshStatistics(db);
  return report;
}

let ready: Promise<void> | undefined;

/** Fills an empty demo database on first use, once per process; `npm run demo` rebuilds it on purpose. */
export function ensureDemo(db: Connection) {
  ready ??= (async () => {
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_pipeline_runs WHERE kind = 'ingest' AND source = $1 AND status = 'ok'", [DEMO_SOURCE]);
    if (!rows[0].n) await buildDemo(db);
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
