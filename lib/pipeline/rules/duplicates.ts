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

export type OpeningCandidate = DuplicateCandidate & { text: string | null; cantons: string[] };

/**
 * The stricter rule of a source that collects from many hiring sites (docs/headcountlabs-plan.md §3.4): the same
 * employer with a canton in common (or none known), and either the same text, or the same title with texts that share
 * most of their words. Without a text on either side, the same title on the same day. Different places are different
 * openings. The earliest is canonical.
 */
export function findSameOpenings(jobs: OpeningCandidate[], similarity: (a: string, b: string) => number | null, enough: number) {
  const byCompany = new Map<string, OpeningCandidate[]>();
  for (const job of [...jobs].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || compareIds(a.id, b.id))) {
    if (!byCompany.has(job.company_id)) byCompany.set(job.company_id, []);
    byCompany.get(job.company_id)!.push(job);
  }
  const duplicateOf = new Map<string, string>();
  for (const group of byCompany.values()) {
    const canonical: OpeningCandidate[] = [];
    for (const job of group) {
      const twin = canonical.find(other => {
        if (job.cantons.length && other.cantons.length && !job.cantons.some(canton => other.cantons.includes(canton))) return false;
        if (job.text && job.text === other.text) return true;
        if (normalize(job.title) !== normalize(other.title)) return false;
        if (!job.text || !other.text) return zurichDate(job.created_at) === zurichDate(other.created_at);
        const shared = similarity(job.text, other.text);
        return shared !== null && shared >= enough;
      });
      if (twin) duplicateOf.set(job.id, twin.id);
      else canonical.push(job);
    }
  }
  return duplicateOf;
}
