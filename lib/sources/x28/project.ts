// From stored x28 tags to the star (docs/data-model.md §4–5, §7): mapped SKILL and numeric JOB_EXPERIENCE
// tags become x28 skill rows, LANGUAGE_SKILL tags become x28 language rows, and the first mapped JOB tag gives
// the x28 values of occupation, role family and IT status (an IT occupation before a non-IT one). Inferred skills are then recomputed. It reads the
// tag map (radar_source_tag_map), so after new mappings (step 5) it re-runs without a new ingest.

import type { Connection } from '../../data/db';
import type { Requirement } from '../../domain/vocabulary';
import { inferSkills, SkillGraph, stronger } from '../../taxonomy/implications';
import { bulkInsert } from '../../pipeline/sql';

/** x28 language levels are coarse; the CEFR equivalents are approximate (data-model §4). */
export const X28_LANGUAGE_LEVELS: Record<string, string> = { ELEMENTARY: 'A2', GOOD: 'B2', NATIVE: 'C2' };
const levelRank = (level: string | null) => ['ELEMENTARY', 'GOOD', 'NATIVE'].indexOf(level ?? '');
export const strongerLevel = (a: string | null, b: string | null) => (levelRank(b) > levelRank(a) ? b : a);

export async function projectX28Tags(db: Connection, jobIds: string[]) {
  if (!jobIds.length) return { skills: 0, languages: 0, unknownLanguages: [] as string[], withOccupation: 0 };
  const ids = [jobIds];

  await db.query("DELETE FROM radar_job_skills WHERE origin = 'source' AND job_id = ANY($1::text[])", ids);
  await db.query(
    `INSERT INTO radar_job_skills(job_id, skill_id, origin, requirement, evidence, source_tag)
     SELECT DISTINCT ON (t.job_id, coalesce(s.canonical_id, s.id))
            t.job_id, coalesce(s.canonical_id, s.id), 'source', 'unknown', t.phrase, t.tag_type || ':' || t.tag_id
     FROM radar_job_tags t
     JOIN radar_source_tag_map m ON m.source = 'x28' AND m.tag_type = t.tag_type AND m.tag_id = t.tag_id
       AND m.concept_type = 'skill' AND m.concept_id IS NOT NULL
     JOIN radar_skills s ON s.id = m.concept_id
     WHERE t.job_id = ANY($1::text[]) AND t.tag_type IN ('SKILL', 'JOB_EXPERIENCE')
     ORDER BY t.job_id, coalesce(s.canonical_id, s.id), t.position`, ids);
  const skills = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_job_skills WHERE origin = 'source' AND job_id = ANY($1::text[])", ids)).rows[0].n;

  await db.query("DELETE FROM radar_job_languages WHERE origin = 'source' AND job_id = ANY($1::text[])", ids);
  await db.query(
    `INSERT INTO radar_job_languages(job_id, language, origin, min_level, requirement, evidence)
     SELECT t.job_id, l.code, 'source', CASE t.level WHEN 'ELEMENTARY' THEN 'A2' WHEN 'GOOD' THEN 'B2' WHEN 'NATIVE' THEN 'C2' END, 'unknown', t.phrase
     FROM radar_job_tags t JOIN radar_languages l ON l.code = lower(t.tag_id)
     WHERE t.tag_type = 'LANGUAGE_SKILL' AND t.job_id = ANY($1::text[])`, ids);
  const languages = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_job_languages WHERE origin = 'source' AND job_id = ANY($1::text[])", ids)).rows[0].n;
  const unknownLanguages = (await db.query<{ tag_id: string }>(
    `SELECT DISTINCT t.tag_id FROM radar_job_tags t LEFT JOIN radar_languages l ON l.code = lower(t.tag_id)
     WHERE t.tag_type = 'LANGUAGE_SKILL' AND l.code IS NULL AND t.job_id = ANY($1::text[]) ORDER BY 1`, ids)).rows.map(row => row.tag_id);

  // x28 values of occupation, role family and IT status: the first JOB tag that maps to an IT occupation, else the
  // first that maps to any occupation. x28 tags context words of a title as JOB tags too ("ICT System Engineer
  // Healthcare" also carries "Pflegefachmann"), so a job is non-IT only when none of its JOB tags is IT.
  const first = (await db.query<{ job_id: string; occupation_id: string; family_id: string; is_it: boolean }>(
    `SELECT DISTINCT ON (t.job_id) t.job_id, m.concept_id AS occupation_id, f.family_id, c.is_it
     FROM radar_job_tags t
     JOIN radar_source_tag_map m ON m.source = 'x28' AND m.tag_type = 'JOB' AND m.tag_id = t.tag_id
       AND m.concept_type = 'occupation' AND m.concept_id IS NOT NULL
     JOIN radar_occupation_families f ON f.occupation_id = m.concept_id
     JOIN radar_role_family_catalog c ON c.id = f.family_id
     WHERE t.tag_type = 'JOB' AND t.job_id = ANY($1::text[])
     ORDER BY t.job_id, c.is_it DESC, t.position`, ids)).rows;
  const byJob = new Map(first.map(row => [row.job_id, row]));
  await bulkInsert(db, 'radar_job_fields', [['job_id', 'text'], ['field', 'text'], ['source_value', 'jsonb']],
    jobIds.flatMap(job_id => {
      const row = byJob.get(job_id);
      return [
        { job_id, field: 'occupation', source_value: row?.occupation_id ?? null },
        { job_id, field: 'role_family', source_value: row?.family_id ?? null },
        { job_id, field: 'is_it', source_value: row ? row.is_it : null },
      ];
    }), { conflict: ['job_id', 'field'] });

  await recomputeInferredSkills(db, jobIds);
  return { skills, languages, unknownLanguages, withOccupation: byJob.size };
}

/** Replaces the inferred skill rows of the given jobs with the closure of their explicit rows (any origin). */
export async function recomputeInferredSkills(db: Connection, jobIds: string[]) {
  const explicit = (await db.query<{ job_id: string; skill_id: string; requirement: Requirement }>(
    "SELECT job_id, skill_id, requirement FROM radar_job_skills WHERE origin <> 'inferred' AND job_id = ANY($1::text[])", [jobIds])).rows;
  await db.query("DELETE FROM radar_job_skills WHERE origin = 'inferred' AND job_id = ANY($1::text[])", [jobIds]);
  if (!explicit.length) return 0;
  const graph = new SkillGraph(
    (await db.query<{ id: string; parent_id: string | null }>('SELECT id, parent_id FROM radar_skills WHERE parent_id IS NOT NULL')).rows,
    (await db.query<{ skill_id: string; implies_skill_id: string }>('SELECT skill_id, implies_skill_id FROM radar_skill_implications')).rows);
  const mentions = new Map<string, { skill_id: string; requirement: Requirement }[]>();
  for (const row of explicit) {
    if (!mentions.has(row.job_id)) mentions.set(row.job_id, []);
    mentions.get(row.job_id)!.push(row);
  }
  const rows = [...mentions].flatMap(([job_id, list]) => {
    // A skill mentioned by several origins counts once, with its strongest requirement.
    const merged = new Map<string, Requirement>();
    for (const mention of list) {
      merged.set(mention.skill_id, stronger(merged.get(mention.skill_id) ?? 'unknown', mention.requirement));
    }
    return inferSkills(graph, [...merged].map(([skill_id, requirement]) => ({ skill_id, requirement })))
      .map(row => ({ job_id, skill_id: row.skill_id, origin: 'inferred', requirement: row.requirement, inferred_from: row.inferred_from }));
  });
  return bulkInsert(db, 'radar_job_skills',
    [['job_id', 'text'], ['skill_id', 'text'], ['origin', 'text'], ['requirement', 'text'], ['inferred_from', 'text[]']], rows);
}
