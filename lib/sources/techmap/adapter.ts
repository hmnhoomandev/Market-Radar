// The TechMap connector's reader (docs/data-pipeline-plan.md §10). Each posting of the job postings API has flat fields
// (title, company, dateCreated, state, city, careerLevel, workType, …) and a schema.org `JobPosting` under `jsonLD`,
// which holds the text and the address (checked against real answers on 2026-12-14). A bare JobPosting is read too.
// Every field is read defensively and what cannot be read is listed, never guessed. It reshapes and validates; the gate
// decides what is kept.

import { htmlToText } from '../html';
import { companyId, fallbackId, levelFromWord, type Adapted, type CanonicalJob } from '../canonical';
import { cantonsOf, parseDate, parseWorkload, type PlaceLookup } from '../csv/adapter';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : value == null ? [] : [value]);
const clean = (value: unknown): string | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};
/** A value that is a plain string or an object holding the string under `name`, `value` or `@id`. */
const named = (value: unknown): string | null => {
  const direct = clean(value);
  if (direct) return direct;
  return isObject(value) ? clean(value.name) ?? clean(value.value) ?? clean(value['@id']) : null;
};

/** The postings in what the API (or a saved copy of its answers) holds: an array, or an object with the array under `data` or `jobs`. */
export function techmapPostings(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (isObject(body)) {
    for (const key of ['result', 'data', 'jobs', 'results']) if (Array.isArray(body[key])) return body[key] as unknown[];
  }
  throw new Error('The answer holds no list of postings (expected an array, or an object with "data").');
}

function placeTexts(posting: Json): string[] {
  const texts: string[] = [];
  for (const location of asList(posting.jobLocation)) {
    if (!isObject(location)) { const text = clean(location); if (text) texts.push(text); continue; }
    const address = isObject(location.address) ? location.address : location;
    // The region is the most exact (a canton); the locality is the fallback.
    for (const key of ['addressRegion', 'addressLocality']) {
      const text = clean(address[key]);
      if (text) texts.push(text);
    }
    const name = clean(location.name);
    if (name) texts.push(name);
  }
  return texts;
}

/** The cantons of a posting: for each location, the first of its texts the lookup knows. */
function cantonsOfPosting(posting: Json, lookup: PlaceLookup) {
  const cantons: string[] = [];
  const unknown: string[] = [];
  for (const location of asList(posting.jobLocation)) {
    const own = placeTexts({ jobLocation: location });
    const found = own.map(text => cantonsOf(text, lookup)).find(result => result.cantons.length);
    if (found) for (const canton of found.cantons) { if (!cantons.includes(canton)) cantons.push(canton); }
    else unknown.push(...own.slice(0, 1));
  }
  return { cantons, unknown };
}

const past = (date: string | null) => (date && Date.parse(date) < Date.now() ? date : null);

export type TechmapAdaptOptions = { source: string; lookup: PlaceLookup };

export function adaptTechmap(body: unknown, options: TechmapAdaptOptions): Adapted {
  const { source, lookup } = options;
  const list = techmapPostings(body);
  const invalid: string[] = [];
  const unknownPlaces = new Map<string, number>();
  const jobs: Adapted['jobs'] = [];
  list.forEach((raw, index) => {
    if (!isObject(raw)) { invalid.push(`record ${index + 1}: not an object`); return; }
    // The schema.org posting first, the API's own flat fields over it where both say something.
    const posting: Json = isObject(raw.jsonLD) ? raw.jsonLD : {};
    const record: Json = { ...posting, ...raw };
    const title = clean(record.title);
    const organization = record.hiringOrganization;
    const companyName = clean(record.company) ?? named(organization);
    const createdAt = parseDate(clean(record.dateCreated) ?? clean(record.datePosted) ?? undefined);
    const errors: string[] = [];
    if (!title) errors.push('no title');
    if (!companyName) errors.push('no company');
    if (!createdAt) errors.push('no valid datePosted');
    if (errors.length || !title || !companyName || !createdAt) { invalid.push(`record ${index + 1}: ${errors.join(', ')}`); return; }
    const url = clean(record.url) ?? clean(record.sameAs);
    const given = named(record.identifier) ?? clean(record.id) ?? clean(record._id);
    const externalId = given ?? fallbackId([url, url ? null : title, url ? null : companyName, url ? null : createdAt.slice(0, 10)]);
    const flat = [clean(record.state), clean(record.city)].filter(Boolean);
    const places = cantonsOfPosting(record, lookup);
    const fromFlat = flat.map(text => cantonsOf(text!, lookup)).find(result => result.cantons.length);
    const cantons = places.cantons.length ? places.cantons : fromFlat?.cantons ?? [];
    const unknown = cantons.length ? [] : places.unknown.length ? places.unknown : flat.slice(0, 1) as string[];
    for (const place of unknown) unknownPlaces.set(place, (unknownPlaces.get(place) ?? 0) + 1);
    const hours = clean(record.workHours) ?? clean(record.workload);
    // Only "full time and nothing else" says a workload; the other work types give no percentage.
    const types = asList(record.workType).map(value => clean(value)).filter(Boolean);
    const workload = parseWorkload(hours ?? (types.length === 1 && types[0] === 'FullTime' ? 'full time' : undefined));
    const description = clean(record.description);
    const language = clean(record.inLanguage) ?? clean(record.language);
    const uid = isObject(organization) ? clean(organization.taxID) ?? clean(organization.vatID) ?? clean(organization.uid) : null;
    jobs.push({
      raw: record,
      job: {
        source, externalId, id: `${source}:${externalId}`, title, url, text: description ? htmlToText(description) : '', createdAt,
        // validThrough and dateExpired are how long the listing is kept, not that the job was closed: only a past date counts.
        updatedAt: parseDate(clean(record.dateModified) ?? undefined), closedAt: past(parseDate(clean(record.validThrough) ?? undefined)),
        language: language?.toLowerCase().slice(0, 2) ?? null,
        level: asList(record.careerLevel).map(value => levelFromWord(clean(value))).find(Boolean) ?? levelFromWord(clean(record.experienceLevel)),
        company: { ...companyId(source, { name: companyName, uid }), name: companyName, uid, agencyFlag: false },
        workloadMin: workload.min, workloadMax: workload.max, cantons,
      } satisfies CanonicalJob,
    });
  });
  const warnings: string[] = [];
  if (unknownPlaces.size) {
    const top = [...unknownPlaces].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([place, count]) => `${place} (${count})`).join(', ');
    warnings.push(`${unknownPlaces.size} places were not recognised and count as "no location": ${top}. Add them to config/places.csv.`);
  }
  if (jobs.length && !jobs.some(({ job }) => job.text)) warnings.push('No posting carries a description: the AI has nothing to read.');
  return { records: list.length, jobs, invalid, warnings };
}
