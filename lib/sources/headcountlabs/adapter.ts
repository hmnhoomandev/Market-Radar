// The Headcount Labs connector's reader (docs/headcountlabs-plan.md §3.5). A job record wraps many values as
// { state, value } (title, employer_name, description, locations) and lists the postings it was built from under
// `postings`. The service is young and its docs disagree in places, so every field is read defensively and what cannot
// be read is listed, never guessed. It reshapes and validates; the intake gate decides what is kept.

import { htmlToText } from '../html';
import { normalize } from '../../taxonomy/normalize';
import { companyId, type Adapted, type CanonicalJob } from '../canonical';
import { cantonsOf, parseDate, type PlaceLookup } from '../csv/adapter';
import type { Seniority } from '../../domain/vocabulary';

export const HEADCOUNT_SOURCE = 'headcountlabs';
export const HEADCOUNT_NAME = 'Headcount Labs';
/** Asked for by the licence (ODbL) wherever the data is shown. */
export const HEADCOUNT_ATTRIBUTION = 'Job data: Headcount Labs (https://headcountlabs.com), ODbL 1.0';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const clean = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
/** The value inside a { state, value } wrapper, or the value itself. */
const unwrap = (value: unknown): unknown => (isObject(value) && ('state' in value || 'value' in value) ? value.value : value);
const text = (value: unknown) => clean(unwrap(value));

const SWISS = /^(ch|che|ch-switzerland|switzerland|schweiz|suisse|svizzera)$/i;

/** "Canton de Vaud", "Zürich (de)", "Basel Area" → the name a lookup knows. */
const placeName = (value: unknown) => clean(value)
  ?.replace(/\([^)]*\)/g, ' ').replace(/\b(?:canton (?:de|of|du)|canton|kanton)\b/gi, ' ').replace(/\barea\b/gi, ' ').replace(/\s+/g, ' ').trim() || null;

/** The Swiss places of a record: its locations, or, when they name no canton, the places of its postings. */
function cantonsOfRecord(record: Json, lookup: PlaceLookup) {
  const cantons: string[] = [];
  const unknown: string[] = [];
  const add = (place: Json) => {
    const country = clean(place.country) ?? clean(place.countryRaw);
    if (!country || !SWISS.test(country)) return;
    const texts = [clean(place.regionCode), placeName(place.region), placeName(place.state), placeName(place.city)]
      .filter((item): item is string => item !== null && !/^not applicable$/i.test(item) && !SWISS.test(item));
    const found = texts.map(item => cantonsOf(item, lookup)).find(result => result.cantons.length);
    if (found) { for (const canton of found.cantons) if (!cantons.includes(canton)) cantons.push(canton); }
    else if (texts.length) unknown.push(texts[texts.length - 1]);
  };
  for (const location of asList(record.locations)) { const place = unwrap(location); if (isObject(place)) add(place); }
  if (!cantons.length) {
    for (const posting of asList(record.postings)) {
      const place = isObject(posting) ? unwrap(posting.location) : null;
      if (!isObject(place)) continue;
      add(place);
      for (const other of asList(place.alternatives)) if (isObject(other)) add(other);
    }
  }
  return { cantons, unknown: cantons.length ? [] : [...new Set(unknown)] };
}

/** The level a title states in whole words; null when it states none, or both ends ("Junior/Senior", "(Senior)"). */
export function levelFromTitle(title: string): Seniority | null {
  const padded = ` ${normalize(title.replace(/\(\s*(?:junior|senior)\s*\)/gi, ' '))} `;
  const has = (...words: string[]) => words.some(word => padded.includes(` ${word} `));
  const junior: Seniority | null = has('intern', 'internship', 'praktikum', 'praktikant', 'praktikantin', 'stagiaire', 'werkstudent') || padded.startsWith(' stage ') ? 'intern'
    : has('apprentice', 'apprenticeship', 'lehrstelle', 'lehrling', 'lernende', 'lernender', 'apprentissage', 'apprenti', 'apprentie', 'apprendista') ? 'apprentice'
      : has('trainee') ? 'trainee' : has('junior') ? 'junior' : null;
  const senior: Seniority | null = has('lead', 'head', 'principal', 'staff') ? 'lead' : has('senior', 'sr') ? 'senior' : null;
  return junior && senior ? null : junior ?? senior;
}

/** "80-100%", "(80 – 100 %)", "60%" in a title. */
export function workloadFromTitle(title: string): { min: number | null; max: number | null } {
  const match = /(\d{2,3})\s*%?\s*(?:-|–|—|bis|to|à)\s*(\d{2,3})\s*%/i.exec(title) ?? /(\d{2,3})\s*%/.exec(title);
  const numbers = match ? match.slice(1).map(Number).filter(number => number >= 10 && number <= 100) : [];
  return numbers.length ? { min: Math.min(...numbers), max: Math.max(...numbers) } : { min: null, max: null };
}

/** The jobs in one answer of the API, or in a saved copy of it. */
export function headcountRecords(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (isObject(body) && Array.isArray(body.data)) return body.data;
  throw new Error('The answer holds no list of jobs (expected an array, or an object with "data").');
}

export type HeadcountFacts = {
  externalId: string; companyName: string | null; remote: boolean; countries: number; open: boolean; updatedAt: string | null;
};

/** What is known about a record even when it cannot be used as a job; null without an id. */
export function headcountFacts(record: unknown, now: Date = new Date()): HeadcountFacts | null {
  if (!isObject(record)) return null;
  const externalId = clean(record.job_id);
  if (!externalId) return null;
  const places = asList(record.locations).map(unwrap).filter(isObject);
  const countries = new Set(places.map(place => clean(place.country)?.toUpperCase()).filter(Boolean)).size;
  const postings = asList(record.postings).filter(isObject);
  const gone = postings.length > 0 && postings.every(posting => posting.posting_status === 'no_longer_listed');
  const updated = parseDate(clean(record.job_updated_at) ?? undefined);
  return {
    externalId, companyName: text(record.employer_name), remote: text(record.work_arrangement) === 'remote', countries,
    open: record.currentness !== 'not_current' && !gone,
    updatedAt: updated && Date.parse(updated) <= now.getTime() + 86_400_000 ? updated : null,
  };
}

export type HeadcountAdaptOptions = { lookup: PlaceLookup; now?: Date };

export function adaptHeadcount(body: unknown, options: HeadcountAdaptOptions): Adapted {
  const { lookup, now = new Date() } = options;
  const source = HEADCOUNT_SOURCE;
  const list = headcountRecords(body);
  const invalid: string[] = [];
  const unknownPlaces = new Map<string, number>();
  const jobs: Adapted['jobs'] = [];
  list.forEach((record, index) => {
    const facts = headcountFacts(record, now);
    if (!facts || !isObject(record)) { invalid.push(`record ${index + 1}: no job_id`); return; }
    const title = text(record.title);
    const companyName = facts.companyName;
    const postings = asList(record.postings).filter(isObject);
    const past = (value: unknown) => { const date = parseDate(clean(value) ?? undefined); return date && Date.parse(date) <= now.getTime() + 86_400_000 ? date : null; };
    const published = postings.map(posting => past(posting.source_posted_at)).filter((date): date is string => date !== null).sort()[0] ?? null;
    const createdAt = published ?? past(record.job_first_seen_at);
    const errors: string[] = [];
    if (!title) errors.push('no title');
    if (!companyName) errors.push('no employer');
    if (!createdAt) errors.push('no date');
    if (errors.length || !title || !companyName || !createdAt) { invalid.push(`record ${index + 1}: ${errors.join(', ')}`); return; }
    // A listed posting's address first: it still answers.
    const url = [...postings].sort((a, b) => Number(a.posting_status !== 'listed') - Number(b.posting_status !== 'listed'))
      .map(posting => text(posting.posting_url) ?? text(posting.application_url)).find(Boolean) ?? null;
    const description = text(record.description);
    const { cantons, unknown } = cantonsOfRecord(record, lookup);
    for (const place of unknown) unknownPlaces.set(place, (unknownPlaces.get(place) ?? 0) + 1);
    const workload = workloadFromTitle(title);
    jobs.push({
      raw: record,
      job: {
        source, externalId: facts.externalId, id: `${source}:${facts.externalId}`, title, url,
        text: description ? (/<[a-z][^>]*>/i.test(description) ? htmlToText(description) : description) : '',
        createdAt, updatedAt: facts.updatedAt, closedAt: facts.open ? null : facts.updatedAt ?? createdAt,
        language: null, level: levelFromTitle(title),
        company: { ...companyId(source, { name: companyName, uid: null }), name: companyName, uid: null, agencyFlag: false },
        workloadMin: workload.min, workloadMax: workload.max, cantons, dateEstimated: published === null,
      } satisfies CanonicalJob,
    });
  });
  const warnings: string[] = [];
  if (unknownPlaces.size) {
    const top = [...unknownPlaces].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([place, count]) => `${place} (${count})`).join(', ');
    warnings.push(`${unknownPlaces.size} places were not recognised and count as "no location": ${top}. Add them to config/places.csv.`);
  }
  return { records: list.length, jobs, invalid, warnings };
}
