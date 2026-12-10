// Duplicate rule (docs/data-model.md §6): jobs with the same normalised title, company and created date
// (Europe/Zurich) form a group. The earliest-created job is canonical, the smallest id breaking ties; the
// others point to it through duplicate_of. The same x28 id loaded again is the same job, not a duplicate.

import { normalize } from '../../taxonomy/normalize';
import { zurichDate } from './flags';

export type DuplicateCandidate = { id: string; title: string; company_id: string; created_at: Date | string };

/** Compares ids such as x28:20964894 by their number when both have one, otherwise as text. */
export function compareIds(a: string, b: string) {
  const [na, nb] = [a, b].map(id => /:(\d+)$/.exec(id)?.[1]);
  if (na && nb && na.length !== nb.length) return na.length - nb.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Maps every duplicate's id to its canonical job's id. Canonical jobs are not in the map. */
export function findDuplicates(jobs: DuplicateCandidate[]) {
  const groups = new Map<string, DuplicateCandidate[]>();
  for (const job of jobs) {
    const key = [normalize(job.title), job.company_id, zurichDate(job.created_at)].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(job);
  }
  const duplicateOf = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [canonical, ...rest] = [...group].sort((a, b) =>
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || compareIds(a.id, b.id));
    for (const job of rest) duplicateOf.set(job.id, canonical.id);
  }
  return duplicateOf;
}
