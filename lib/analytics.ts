import type { Posting } from './market';

export type Query = Record<string, string | string[] | undefined>;
export const one = (query: Query, key: string) => {
  const value = query[key];
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
};
export const many = (query: Query, key: string) => {
  const value = query[key];
  return Array.isArray(value) ? value : value ? [value] : [];
};

export function url(path: string, query: Query, changes: Query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, ...changes })) {
    for (const item of Array.isArray(value) ? value : [value]) if (item) params.append(key, item);
  }
  return params.size ? path + '?' + params : path;
}

export function reportingDate(query: Query, key: string) {
  const value = one(query, key);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value ? value : '';
}

export function filterPostings(rows: Posting[], query: Query) {
  const skills = many(query, 'skill');
  const active = reportingDate(query, 'active');
  const from = reportingDate(query, 'from');
  const to = reportingDate(query, 'to');
  return rows.filter(row => {
    if (active ? row.date > active || (row.closed && row.closed <= active) : (from && row.date < from) || (to && row.date > to)) return false;
    const location = one(query, 'canton');
    if (location && (location === 'Unknown' ? row.locations.length : !row.locations.includes(location))) return false;
    for (const field of ['role', 'industry', 'seniority', 'language', 'source', 'employer'] as const) {
      if (one(query, field) && one(query, field) !== row[field]) return false;
    }
    if (one(query, 'internship') === 'yes' && !row.internship) return false;
    const use = one(query, 'use');
    const matches = (skill: string) => row.skills.some(evidence => evidence.name === skill && (!use || evidence.use === use));
    if (skills.length && !(one(query, 'match') === 'all' ? skills.every(matches) : skills.some(matches))) return false;
    return !use || skills.length > 0 || row.skills.some(evidence => evidence.use === use);
  });
}

export function groups(rows: Posting[], keys: (row: Posting) => string[]) {
  const counts = new Map<string, number>();
  for (const row of rows) for (const key of new Set(keys(row))) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export const distinct = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
