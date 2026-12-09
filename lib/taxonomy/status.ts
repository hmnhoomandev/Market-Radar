// What the reference data looks like now: latest syncs and row counts, for /quality and the CLI.

import type { Connection } from '../data/db';

export type TaxonomyVersion = { id: number; source: string; version: string; synced_at: Date; stats: Record<string, unknown>; failures: unknown[] };

export async function taxonomyStatus(db: Connection) {
  const versions = (await db.query<TaxonomyVersion>(
    `SELECT DISTINCT ON (source) id, source, version, synced_at, stats, failures
     FROM radar_taxonomy_versions ORDER BY source, synced_at DESC`)).rows;
  const counts = (await db.query<Record<string, number>>(`SELECT
      (SELECT count(*)::int FROM radar_occupations) AS occupations,
      (SELECT count(*)::int FROM radar_isco_groups) AS isco_groups,
      (SELECT count(*)::int FROM radar_skills WHERE origin = 'esco') AS esco_skills,
      (SELECT count(*)::int FROM radar_skills WHERE origin = 'esco' AND kind = 'hard') AS esco_hard,
      (SELECT count(*)::int FROM radar_skills WHERE origin = 'esco' AND kind = 'soft') AS esco_soft,
      (SELECT count(*)::int FROM radar_skills WHERE origin = 'esco' AND kind = 'language') AS esco_language,
      (SELECT count(*)::int FROM radar_skills WHERE origin = 'esco' AND canonical_id IS NOT NULL) AS esco_linked_to_catalogue,
      (SELECT count(*)::int FROM radar_skills WHERE id LIKE 'tech:%' AND level = 'category') AS tech_categories,
      (SELECT count(*)::int FROM radar_skills WHERE id LIKE 'tech:%' AND level = 'skill') AS tech_skills,
      (SELECT count(*)::int FROM radar_skills WHERE id LIKE 'tech:%' AND level = 'tool') AS tech_tools,
      (SELECT count(*)::int FROM radar_skills WHERE id LIKE 'soft:%') AS soft_skills,
      (SELECT count(*)::int FROM radar_skill_implications) AS implications,
      (SELECT count(*)::int FROM radar_occupation_skills) AS occupation_skills,
      (SELECT count(*)::int FROM radar_role_family_catalog) AS role_families,
      (SELECT count(*)::int FROM radar_role_family_members) AS role_family_members,
      (SELECT count(*)::int FROM radar_aliases) AS aliases,
      (SELECT count(*)::int FROM radar_languages) AS languages,
      (SELECT count(*)::int FROM radar_cantons) AS cantons,
      (SELECT count(*)::int FROM radar_industries) AS industries,
      (SELECT count(*)::int FROM radar_agencies) AS agencies,
      (SELECT count(*)::int FROM radar_source_tag_map) AS source_tag_mappings`)).rows[0];
  // Labels per language: the plan's target is ESCO in DE, FR, IT and EN.
  const languages = (await db.query<{ lang: string; occupations: number; skills: number }>(
    `SELECT lang,
       (SELECT count(*)::int FROM radar_occupations WHERE labels ? lang) AS occupations,
       (SELECT count(*)::int FROM radar_skills WHERE origin = 'esco' AND labels ? lang) AS skills
     FROM unnest(ARRAY['de','fr','it','en']) AS lang`)).rows;
  // ESCO occupations per role family, through the membership rules (docs/data-model.md §2).
  const families = (await db.query<{ id: string; label_en: string; is_it: boolean; refines: string[]; occupations: number }>(
    `SELECT c.id, c.label_en, c.is_it, c.refines, count(f.occupation_id)::int AS occupations
     FROM radar_role_family_catalog c LEFT JOIN radar_occupation_families f ON f.family_id = c.id
     GROUP BY c.id, c.label_en, c.is_it, c.refines, c.sort ORDER BY c.sort`)).rows;
  return { versions, counts, languages, families };
}
