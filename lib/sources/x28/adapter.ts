// The x28 adapter (docs/data-model.md §5): flattens one posting of an x28 JSON export into the fields the
// pipeline needs. It only reshapes and validates; cleaning and rules come later (lib/pipeline/load.ts).
// x28 data never goes into Git (plan D12): tests use synthetic postings in the same shape.

import { readFile } from 'node:fs/promises';
import type { Market, Sample, SizeClass, X28TagType } from '../../domain/vocabulary';
import { samples, x28TagTypes } from '../../domain/vocabulary';

export type X28Tag = { type: X28TagType; id: string; name: string; phrase: string | null; level: string | null; position: number };

export type X28Company = {
  sourceId: string;
  id: string;
  name: string;
  uid: string | null;
  agencyFlag: boolean;
  sizeClass: SizeClass | null;
  market: Market | null;
  industryIds: string[];
};

export type X28Job = {
  externalId: string;
  id: string;
  title: string;
  url: string | null;
  createdAt: string;
  updatedAt: string | null;
  deleted: boolean;
  /** The language code as x28 gives it; not yet checked against the allowed posting languages. */
  language: string | null;
  sample: Sample | null;
  /** x28 seniority: only JUNIOR occurs. Null means unknown, never "not junior". */
  junior: boolean | null;
  /** The original text. It can contain personal data and must be cleaned before it is stored or sent anywhere. */
  text: string;
  company: X28Company;
  workloadMin: number | null;
  workloadMax: number | null;
  /** Canton codes of the geolocations, in x28 order; Liechtenstein becomes LI. */
  cantons: string[];
  tags: X28Tag[];
};

export type AdaptResult = { job: X28Job; warnings: string[] } | { job: null; errors: string[] };

const sizes: Record<string, SizeClass> = { 57000001: 'micro', 57000002: 'small', 57000003: 'medium', 57000004: 'large' };
const marketIds: Record<string, Market> = { 56000001: 'international', 56000002: 'national', 56000003: 'regional' };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
const id = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
const list = (value: unknown) => Array.isArray(value) ? value.filter(isObject) : [];
const timestamp = (value: unknown) => {
  const raw = text(value);
  return raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw).toISOString() : null;
};
const percent = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;

export function adaptX28(record: unknown): AdaptResult {
  if (!isObject(record)) return { job: null, errors: ['not an object'] };
  const errors: string[] = [];
  const warnings: string[] = [];
  const externalId = id(record.id);
  const title = text(record.title);
  const createdAt = timestamp(record.created);
  const company = isObject(record.company) ? record.company : null;
  const companyId = company ? id(company.id) : null;
  const companyName = company ? text(company.name) : null;
  if (!externalId) errors.push('no id');
  if (!title) errors.push('no title');
  if (!createdAt) errors.push('no valid created date');
  if (!companyId || !companyName) errors.push('no company id or name');
  if (errors.length || !externalId || !title || !createdAt || !company || !companyId || !companyName) return { job: null, errors };

  const companyMeta = list(company.metadata);
  const size = isObject(company.size) ? id(company.size.id) : null;
  const marketId = companyMeta.map(item => item.type === 'MARKET' ? id(item.id) : null).find(Boolean) ?? null;

  const quota = isObject(record.workquota) ? record.workquota : {};
  let workloadMin = percent(quota.minimum);
  let workloadMax = percent(quota.maximum);
  if ((quota.minimum != null && workloadMin === null) || (quota.maximum != null && workloadMax === null)
    || (workloadMin !== null && workloadMax !== null && workloadMin > workloadMax)) {
    warnings.push(`workload ${JSON.stringify(quota)} ignored`);
    workloadMin = workloadMax = null;
  }

  const cantons: string[] = [];
  for (const place of list(record.geolocations)) {
    const country = text(place.country)?.toUpperCase();
    const canton = country === 'LI' ? 'LI' : text(place.province)?.toUpperCase();
    if (canton) cantons.push(canton);
    else warnings.push('a geolocation without canton');
  }

  const tags: X28Tag[] = [];
  list(record.metadata).forEach((item, position) => {
    const type = x28TagTypes.find(known => known === item.type);
    const tagId = id(item.id);
    const name = text(item.name);
    if (!type || !tagId || !name) {
      warnings.push(`tag ${String(item.type)}:${String(item.id)} skipped`);
      return;
    }
    tags.push({ type, id: tagId, name, phrase: text(item.phrase), level: text(item.level), position });
  });

  const seniority = text(record.seniority);
  const sample = samples.find(known => known === record.sample) ?? null;
  return {
    job: {
      externalId,
      id: `x28:${externalId}`,
      title,
      url: text(record.url),
      createdAt,
      updatedAt: timestamp(record.updated),
      deleted: record.deleted === true,
      language: text(record.language)?.toLowerCase() ?? null,
      sample,
      junior: seniority === 'JUNIOR' ? true : null,
      text: typeof record.plaincontent === 'string' ? record.plaincontent : '',
      company: {
        sourceId: companyId,
        id: `x28:${companyId}`,
        name: companyName,
        uid: text(company.uid),
        agencyFlag: company.recruitmentagency === true,
        sizeClass: size ? sizes[size] ?? null : null,
        market: marketId ? marketIds[marketId] ?? null : null,
        industryIds: [...new Set(companyMeta.flatMap(item => item.type === 'INDUSTRY' && id(item.id) ? [id(item.id)!] : []))],
      },
      workloadMin,
      workloadMax,
      cantons,
      tags,
    },
    warnings,
  };
}

/** Reads an x28 export: a JSON array of postings, or an object with the postings under `jobs` or `items`. */
export async function readX28File(path: string): Promise<unknown[]> {
  const data: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (Array.isArray(data)) return data;
  if (isObject(data)) for (const key of ['jobs', 'items']) if (Array.isArray(data[key])) return data[key] as unknown[];
  throw new Error('An x28 file must hold a JSON array of postings, or an object with a "jobs" or "items" array.');
}
