import { monthLabel, periodLabel } from '../format';
import type { Connection } from '../data/db';
import { url, type Query } from '../query';
import { emptyFilter, filterQuery, type EducationBucket, type ExperienceBucket, type Filter } from './filter';

/** Helpers for the Overview dashboard: links that change the filter, and labels for the active-filter chips. */

export const OVERVIEW_PATH = '/';

export const experienceLabels: Record<ExperienceBucket, string> = {
  '0-1': 'None or up to 1 year', '2-3': '2–3 years', '4+': '4 years or more', unknown: 'Not stated',
};
export const educationLabels: Record<EducationBucket, string> = {
  none: 'No formal qualification', vocational: 'Vocational (EBA, EFZ)', tertiary: 'Tertiary (HF, FH, university)', unknown: 'Not stated',
};

type ListKey = 'canton' | 'role' | 'occ' | 'skill' | 'soft' | 'lang' | 'langset' | 'company' | 'exp' | 'edu';
export const listKeys: ListKey[] = ['canton', 'role', 'occ', 'skill', 'soft', 'lang', 'langset', 'company', 'exp', 'edu'];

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

/** M8 column click: selects that month, or clears the period when it is already the only month selected. */
export const monthHref = (filter: Filter, month: string) => explorerHref(filter, next => {
  const only = next.from === month && next.to === month;
  next.from = only ? null : month;
  next.to = only ? null : month;
});

/** Removes every filter; the Overview's panel settings stay. */
export const clearAll: FilterChange = next => {
  const { employersWithAgencies, trendMonths, skillView, barrierView, languageView } = next;
  Object.assign(next, emptyFilter(), { employersWithAgencies, trendMonths, skillView, barrierView, languageView });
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
    skill: await lookup('SELECT id, label_en AS label FROM radar_skills WHERE id = ANY($1)', filter.skill),
    soft: await lookup('SELECT id, label_en AS label FROM radar_skills WHERE id = ANY($1)', filter.soft),
    lang: await lookup('SELECT code AS id, label_en AS label FROM radar_languages WHERE code = ANY($1)', filter.lang),
    langset: new Map(),
    company: await lookup('SELECT id, name AS label FROM radar_companies WHERE id = ANY($1)', filter.company),
    exp: new Map(Object.entries(experienceLabels)),
    edu: new Map(Object.entries(educationLabels)),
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
