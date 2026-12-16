import { monthLabel, periodLabel } from '../format';
import type { Connection } from '../data/db';
import { url, type Query } from '../query';
import {
  educationBuckets, levelBuckets, type LevelBucket, emptyFilter, experienceBuckets, filterQuery, hardSkillRowsSql, monthSql, statedLanguagesSql, type EducationBucket, type ExperienceBucket, type Filter,
} from './filter';
import { sourceName } from '../pipeline/sources';

/** Helpers for the Overview dashboard: links that change the filter, and labels for the active-filter chips. */

export const OVERVIEW_PATH = '/';

export const experienceLabels: Record<ExperienceBucket, string> = {
  '0-1': 'None or up to 1 year', '2-3': '2–3 years', '4+': '4 years or more', unknown: 'Not stated',
};
export const educationLabels: Record<EducationBucket, string> = {
  none: 'No formal qualification', vocational: 'Vocational (EBA, EFZ)', tertiary: 'Tertiary (HF, FH, university)', unknown: 'Not stated',
};

export const levelLabels: Record<LevelBucket, string> = { junior: 'Junior', middle: 'Middle', senior: 'Senior', unknown: 'Not stated' };

type ListKey = 'canton' | 'role' | 'occ' | 'skill' | 'soft' | 'lang' | 'langset' | 'company' | 'exp' | 'edu' | 'level' | 'source';
export const listKeys: ListKey[] = ['canton', 'role', 'occ', 'skill', 'soft', 'lang', 'langset', 'company', 'exp', 'edu', 'level', 'source'];

const copy = (filter: Filter): Filter => ({
  ...filter,
  ...Object.fromEntries(listKeys.map(key => [key, [...filter[key]]])),
  dropped: [],
});

export type FilterChange = (next: Filter) => void;

/** A page URL for the filter after `change`, with the page's own parameters; the current filter is not modified. */
export function filterHref(path: string, filter: Filter, change: FilterChange = () => {}, extra: Query = {}) {
  const next = copy(filter);
  change(next);
  return url(path, { ...filterQuery(next), ...extra });
}

/** The Overview URL for the filter after `change`. */
export const explorerHref = (filter: Filter, change: FilterChange = () => {}) => filterHref(OVERVIEW_PATH, filter, change);

export const toggled = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter(item => item !== value) : [...list, value]);

/** Adds or removes one value of a list parameter. */
export const toggleHref = (filter: Filter, key: ListKey, value: string) =>
  explorerHref(filter, next => { (next[key] as string[]) = toggled(next[key] as string[], value); });

/**
 * M4 row click: a selected row is removed; otherwise the row is added and the node the panel drilled into is
 * dropped, so that a click on a child moves one level down instead of selecting parent and child together.
 */
export const skillRowHref = (filter: Filter, id: string, parent: string | null) => explorerHref(filter, next => {
  next.skill = next.skill.includes(id) ? next.skill.filter(item => item !== id) : [...next.skill.filter(item => item !== parent), id];
});

/**
 * A click on a language or tool (docs/insights-plan.md I3): a selected one is removed; otherwise it is added and
 * the skills above it are dropped, so that clicking Django under a Python filter narrows instead of widening.
 */
export const techRowHref = (filter: Filter, id: string, ancestors: string[]) => explorerHref(filter, next => {
  next.skill = next.skill.includes(id) ? next.skill.filter(item => item !== id) : [...next.skill.filter(item => !ancestors.includes(item)), id];
});

/** M8 column click: selects that month, or clears the period when it is already the only month selected. */
export const monthHref = (filter: Filter, month: string) => explorerHref(filter, next => {
  const only = next.from === month && next.to === month;
  next.from = only ? null : month;
  next.to = only ? null : month;
});

/** Removes every filter; the Overview's panel settings stay. */
export const clearAll: FilterChange = next => {
  const { employersWithAgencies, trendMonths, skillView, barrierView, languageView, techView } = next;
  Object.assign(next, emptyFilter(), { employersWithAgencies, trendMonths, skillView, barrierView, languageView, techView });
};
export const clearHref = (filter: Filter) => explorerHref(filter, clearAll);

export type Chip = { label: string; group: string; href: string };

/** One removable chip per active filter value, labelled from the reference tables; `href` builds the removal links. */
export async function filterChips(db: Connection, filter: Filter, href: (change: FilterChange) => string = change => explorerHref(filter, change)): Promise<Chip[]> {
  const lookup = async (sql: string, ids: string[]) => ids.length
    ? new Map((await db.query<{ id: string; label: string }>(sql, [ids])).rows.map(row => [row.id, row.label]))
    : new Map<string, string>();
  const labels: Record<ListKey, Map<string, string>> = {
    canton: await lookup('SELECT code AS id, label FROM radar_cantons WHERE code = ANY($1)', filter.canton),
    role: await lookup('SELECT id, label_en AS label FROM radar_role_family_catalog WHERE id = ANY($1)', filter.role),
    occ: await lookup('SELECT id, label_en AS label FROM radar_occupations WHERE id = ANY($1)', filter.occ),
    skill: await lookup('SELECT id, radar_label(label_en) AS label FROM radar_skills WHERE id = ANY($1)', filter.skill),
    soft: await lookup('SELECT id, radar_label(label_en) AS label FROM radar_skills WHERE id = ANY($1)', filter.soft),
    lang: await lookup('SELECT code AS id, label_en AS label FROM radar_languages WHERE code = ANY($1)', filter.lang),
    langset: new Map(),
    company: await lookup('SELECT company_id AS id, name AS label FROM radar_employers WHERE company_id = ANY($1)', filter.company),
    exp: new Map(Object.entries(experienceLabels)),
    edu: new Map(Object.entries(educationLabels)),
    level: new Map(Object.entries(levelLabels)),
    source: new Map(filter.source.map(source => [source, sourceName(source)])),
  };
  if (filter.canton.includes('unknown')) labels.canton.set('unknown', 'No location');
  const languages = filter.langset.length ? await lookup('SELECT code AS id, label_en AS label FROM radar_languages WHERE code = ANY($1)',
    [...new Set(filter.langset.flatMap(key => key.split('+')))]) : new Map<string, string>();
  for (const key of filter.langset) {
    labels.langset.set(key, key === 'none' ? 'No required language stated' : key.split('+').map(code => languages.get(code) ?? code).join(' + '));
  }
  const groups: Record<ListKey, string> = {
    canton: 'Canton', role: 'Role', occ: 'Occupation', skill: 'Skill', soft: 'Soft skill', lang: 'Language',
    langset: 'Languages', company: 'Employer', exp: 'Experience', edu: 'Education',
    level: 'Level', source: 'Source',
  };
  const chips: Chip[] = [];
  if (filter.from || filter.to) {
    const label = filter.from && filter.to ? periodLabel(filter.from, filter.to) : filter.from ? `from ${monthLabel(filter.from)}` : `until ${monthLabel(filter.to!)}`;
    chips.push({ group: 'Created', label, href: href(next => { next.from = null; next.to = null; }) });
  }
  for (const key of listKeys) {
    for (const value of filter[key]) {
      chips.push({ group: groups[key], label: labels[key].get(value) ?? value, href: href(next => { (next[key] as string[]) = toggled(next[key] as string[], value); }) });
    }
  }
  return chips;
}

/** The selection in words, as the chips name it, with the switches: "Zürich · open to beginners", or "all IT jobs". */
export async function selectionLabel(db: Connection, filter: Filter) {
  const chips = await filterChips(db, filter);
  const flags = [filter.entry && 'open to beginners', filter.reach && 'for our learners', filter.excludeAgencies && 'direct employers only', filter.excludeStale && 'stale hidden'];
  const parts = [...chips.map(chip => chip.label), ...flags.filter((flag): flag is string => Boolean(flag))];
  return parts.length ? parts.join(' · ') : 'all IT jobs';
}

// Choices for the "+ Canton", "+ Employer", ... selects ------------------------------------------------------

export type Choice = { value: string; label: string };
/** Choices under a heading; `key` is the heading's own id (the role family of occupations, the category of skills). */
export type ChoiceGroup = { key: string; label: string; options: Choice[] };
/** The values a filter can take, with their jobs in the whole universe; values without jobs are left out. */
export type FilterOptions = {
  canton: Choice[]; role: Choice[]; occ: ChoiceGroup[]; company: Choice[]; skill: ChoiceGroup[];
  soft: Choice[]; lang: Choice[]; exp: Choice[]; edu: Choice[]; level: Choice[];
  /** Offered only when the counted jobs come from more than one source. */
  source: Choice[];
  /** Created months with jobs, newest first, for the period selects. */
  month: Choice[];
};

const counted = (label: string, count: number) => `${label} (${count})`;
/** Indents a choice inside its group; options cannot hold markup, so the indent is spaces and a dash. */
const indent = (depth: number) => ' '.repeat(depth) + (depth ? '– ' : '');

export async function filterOptions(db: Connection): Promise<FilterOptions> {
  type Row = { value: string; label: string; count: number };
  const rows = async <T extends object = Row>(sql: string) => (await db.query<T>(sql)).rows;
  const canton = await rows(`SELECT c.code AS value, c.label, count(DISTINCT u.id)::int AS count FROM radar_cantons c
    JOIN radar_job_locations l ON l.canton = c.code JOIN radar_universe u ON u.id = l.job_id GROUP BY c.code, c.label ORDER BY c.label`);
  const role = await rows(`SELECT f.id AS value, f.label_en AS label, count(*)::int AS count FROM radar_universe u
    JOIN radar_role_family_catalog f ON f.id = u.role_family_id WHERE f.is_it GROUP BY f.id, f.label_en, f.sort ORDER BY f.sort, f.label_en`);
  const occ = await rows<Row & { family: string; family_label: string }>(`SELECT f.id AS family, f.label_en AS family_label, o.id AS value,
      o.label_en AS label, count(*)::int AS count
    FROM radar_universe u JOIN radar_occupations o ON o.id = u.occupation_id JOIN radar_role_family_catalog f ON f.id = u.role_family_id
    GROUP BY f.id, f.label_en, f.sort, o.id, o.label_en ORDER BY f.sort, f.label_en, o.label_en`);
  const company = await rows(`SELECT c.id AS value, c.name AS label, count(*)::int AS count FROM radar_universe u
    JOIN radar_employers c ON c.company_id = u.company_id GROUP BY c.id, c.name ORDER BY count(*) DESC, lower(c.name), c.id`);
  const skills = await rows<Row & { level: string; parent: string | null; category: string }>(`
    WITH counts AS (SELECT h.skill_id, count(DISTINCT h.job_id)::int AS count FROM (${hardSkillRowsSql}) h JOIN radar_universe u ON u.id = h.job_id GROUP BY h.skill_id)
    SELECT k.id AS value, radar_label(k.label_en) AS label, k.level, k.parent_id AS parent, counts.count,
      CASE k.level WHEN 'category' THEN k.id WHEN 'skill' THEN k.parent_id ELSE (SELECT p.parent_id FROM radar_skills p WHERE p.id = k.parent_id) END AS category
    FROM radar_skills k JOIN counts ON counts.skill_id = k.id WHERE k.kind = 'hard' ORDER BY k.label_en`);
  const soft = await rows(`SELECT k.id AS value, radar_label(k.label_en) AS label, count(DISTINCT s.job_id)::int AS count FROM radar_job_skills s
    JOIN radar_universe u ON u.id = s.job_id JOIN radar_skills k ON k.id = s.skill_id
    WHERE k.kind = 'soft' AND s.origin <> 'inferred' GROUP BY k.id, k.label_en ORDER BY k.label_en`);
  const lang = await rows(`SELECT g.code AS value, g.label_en AS label, count(DISTINCT s.job_id)::int AS count FROM (${statedLanguagesSql}) s
    JOIN radar_universe u ON u.id = s.job_id JOIN radar_languages g ON g.code = s.language GROUP BY g.code, g.label_en ORDER BY count(DISTINCT s.job_id) DESC, g.label_en`);

  const level = await rows(`SELECT coalesce(u.seniority_group, 'unknown') AS value, '' AS label, count(*)::int AS count
    FROM radar_universe u GROUP BY 1`);
  const source = await rows(`SELECT u.source AS value, '' AS label, count(*)::int AS count FROM radar_universe u GROUP BY u.source ORDER BY count(*) DESC, u.source`);
  const months = await rows<{ month: string }>(`SELECT DISTINCT ${monthSql('u')} AS month FROM radar_universe u ORDER BY 1 DESC`);
  const families = new Map<string, ChoiceGroup>();
  for (const row of occ) {
    const group = families.get(row.family) ?? { key: row.family, label: row.family_label, options: [] };
    group.options.push({ value: row.value, label: counted(row.label, row.count) });
    families.set(row.family, group);
  }
  // Skills by category: the category itself, then each skill with its tools under it.
  const categories = skills.filter(row => row.level === 'category').sort((a, b) => a.label.localeCompare(b.label));
  const skill = categories.map(category => ({
    key: category.value, label: category.label,
    options: [
      { value: category.value, label: counted(`All of ${category.label}`, category.count) },
      ...skills.filter(row => row.level === 'skill' && row.parent === category.value).flatMap(item => [
        { value: item.value, label: indent(0) + counted(item.label, item.count) },
        ...skills.filter(row => row.level === 'tool' && row.parent === item.value).map(tool => ({ value: tool.value, label: indent(1) + counted(tool.label, tool.count) })),
      ]),
    ],
  }));
  const plain = (list: Row[]) => list.map(row => ({ value: row.value, label: counted(row.label, row.count) }));
  return {
    canton: canton.map(row => ({ value: row.value, label: `${row.label} · ${row.value} (${row.count})` })),
    role: plain(role), occ: [...families.values()], company: plain(company), skill, soft: plain(soft), lang: plain(lang),
    exp: experienceBuckets.map(bucket => ({ value: bucket, label: experienceLabels[bucket] })),
    edu: educationBuckets.map(bucket => ({ value: bucket, label: educationLabels[bucket] })),
    level: levelBuckets.flatMap(bucket => level.filter(row => row.value === bucket)
      .map(row => ({ value: bucket, label: counted(levelLabels[bucket], row.count) }))),
    source: source.length > 1 ? source.map(row => ({ value: row.value, label: counted(sourceName(row.value), row.count) })) : [],
    month: months.map(row => ({ value: row.month, label: monthLabel(row.month) })),
  };
}
