// The TechMap connector's reader (docs/data-pipeline-plan.md §10). TechMap's job postings API answers with
// schema.org `JobPosting` objects (JSON-LD). The shape is known from the provider's public helper only (url, title,
// description, datePosted, hiringOrganization, jobLocation, baseSalary, "many more"), so every field is read
// defensively and what cannot be read is listed, never guessed. It reshapes and validates; the gate decides what is kept.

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
    for (const key of ['data', 'jobs', 'results']) if (Array.isArray(body[key])) return body[key] as unknown[];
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

export type TechmapAdaptOptions = { source: string; lookup: PlaceLookup };

export function adaptTechmap(body: unknown, options: TechmapAdaptOptions): Adapted {
  const { source, lookup } = options;
  const list = techmapPostings(body);
  const invalid: string[] = [];
  const unknownPlaces = new Map<string, number>();
  const jobs: Adapted['jobs'] = [];
  list.forEach((record, index) => {
    if (!isObject(record)) { invalid.push(`record ${index + 1}: not an object`); return; }
    const title = clean(record.title);
    const organization = record.hiringOrganization;
    const companyName = named(organization);
    const createdAt = parseDate(clean(record.datePosted) ?? clean(record.dateCreated) ?? undefined);
    const errors: string[] = [];
    if (!title) errors.push('no title');
    if (!companyName) errors.push('no company');
    if (!createdAt) errors.push('no valid datePosted');
    if (errors.length || !title || !companyName || !createdAt) { invalid.push(`record ${index + 1}: ${errors.join(', ')}`); return; }
    const url = clean(record.url) ?? clean(record.sameAs);
    const given = named(record.identifier) ?? clean(record.id) ?? clean(record._id);
    const externalId = given ?? fallbackId([url, url ? null : title, url ? null : companyName, url ? null : createdAt.slice(0, 10)]);
    const { cantons, unknown } = cantonsOfPosting(record, lookup);
    for (const place of unknown) unknownPlaces.set(place, (unknownPlaces.get(place) ?? 0) + 1);
    const hours = clean(record.workHours) ?? clean(record.workload);
    const workload = parseWorkload(hours ?? undefined);
    const description = clean(record.description);
    const language = clean(record.inLanguage) ?? clean(record.language);
    const uid = isObject(organization) ? clean(organization.taxID) ?? clean(organization.vatID) ?? clean(organization.uid) : null;
    jobs.push({
      raw: record,
      job: {
        source, externalId, id: `${source}:${externalId}`, title, url, text: description ? htmlToText(description) : '', createdAt,
        updatedAt: parseDate(clean(record.dateModified) ?? undefined), closedAt: parseDate(clean(record.validThrough) ?? undefined),
        language: language?.toLowerCase().slice(0, 2) ?? null,
        level: levelFromWord(clean(record.careerLevel) ?? clean(record.experienceLevel)),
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
