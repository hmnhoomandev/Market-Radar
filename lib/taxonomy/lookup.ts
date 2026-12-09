// Finding concepts by spelling (docs/mvp-plan.md §4.2–4.3): a term is normalised and matched against
// radar_aliases. ESCO skills covered by the catalogue resolve to the catalogue entry (canonical_id).

import type { Connection } from '../data/db';
import type { AliasOrigin, ConceptType } from '../domain/vocabulary';
import { normalize } from './normalize';

export type LookupCandidate = { concept_id: string; alias: string; origin: AliasOrigin; reviewed: boolean };
export type LookupResult =
  | { status: 'match'; concept_id: string; candidates: LookupCandidate[] }
  | { status: 'ambiguous' | 'none'; concept_id: null; candidates: LookupCandidate[] };

/** Looks up many terms of one concept type at once. The result has one entry per distinct input term. */
export async function lookupMany(db: Connection, conceptType: ConceptType, terms: string[]) {
  const norms = new Map(terms.map(term => [term, normalize(term)]));
  const { rows } = await db.query<LookupCandidate & { alias_norm: string }>(
    `SELECT a.alias_norm, coalesce(s.canonical_id, a.concept_id) AS concept_id, a.alias, a.origin, a.reviewed
     FROM radar_aliases a LEFT JOIN radar_skills s ON a.concept_type = 'skill' AND s.id = a.concept_id
     WHERE a.concept_type = $1 AND a.alias_norm = ANY($2::text[])
     ORDER BY a.alias_norm, (a.origin = 'radar') DESC, a.reviewed DESC, a.concept_id`,
    [conceptType, [...new Set(norms.values())].filter(Boolean)]);
  const byNorm = new Map<string, LookupCandidate[]>();
  for (const { alias_norm, ...candidate } of rows) {
    if (!byNorm.has(alias_norm)) byNorm.set(alias_norm, []);
    byNorm.get(alias_norm)!.push(candidate);
  }
  const results = new Map<string, LookupResult>();
  for (const [term, norm] of norms) {
    const candidates = byNorm.get(norm) ?? [];
    // Our own aliases win: ESCO alternative labels are noisy across languages (French "CMS" names
    // surface-mount technology, German "SQL" names database management systems).
    const ours = candidates.filter(candidate => candidate.origin === 'radar');
    const ids = [...new Set((ours.length ? ours : candidates).map(candidate => candidate.concept_id))];
    results.set(term, ids.length === 1
      ? { status: 'match', concept_id: ids[0], candidates }
      : { status: ids.length ? 'ambiguous' : 'none', concept_id: null, candidates });
  }
  return results;
}

export async function lookup(db: Connection, conceptType: ConceptType, term: string) {
  return (await lookupMany(db, conceptType, [term])).get(term)!;
}
