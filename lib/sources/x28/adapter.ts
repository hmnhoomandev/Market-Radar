// The x28 adapter (docs/data-model.md §5): flattens one posting of an x28 JSON export into the fields the
// pipeline needs. It only reshapes and validates; cleaning and rules come later (lib/pipeline/load.ts).
// x28 data never goes into Git (plan D12): tests use synthetic postings in the same shape.
//
// x28 sends two shapes (docs/data-pipeline-plan.md step 2): the first sample, a JSON array with lower-case field
// names (`plaincontent`, `geolocations`, `workquota`, `metadata`), and the archive, one posting per line in camel
// case (`content` as HTML, `locations`, `workQuota`, `metaData`). Keys are compared in lower case, so one adapter
// reads both.

import { readFile } from 'node:fs/promises';
import type { Market, Sample, Seniority, SizeClass, X28TagType } from '../../domain/vocabulary';
import { samples, x28TagTypes } from '../../domain/vocabulary';
import { htmlToText } from '../html';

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
  /** The source removed the posting (a boolean `deleted: true`): not counted. */
  deleted: boolean;
  /** When the posting closed, as the archive's `deleted` date says: a closed posting still counts for the period it was published in. */
  closedAt: string | null;
  /** The language code as x28 gives it; not yet checked against the allowed posting languages. */
  language: string | null;
  sample: Sample | null;
  /** x28's own level word (JUNIOR, INTERN, TRAINEE, ASSISTANT), upper case; null when it says none. */
  seniority: string | null;
  /** x28's level word as one of our finer labels (JUNIOR, INTERN, TRAINEE, ASSISTANT); null when it says none. */
  level: Seniority | null;
  /** True for every junior-group label (junior, intern, trainee, assistant). Null means unknown, never "not junior". */
  junior: boolean | null;
  /** The original text, as plain text. It can contain personal data and must be cleaned before it is stored or sent anywhere. */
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
/** Tag types x28 sends that the model has no use for (yet): skipped without a warning per tag. */
/** x28's level words and the finer labels they give (data-pipeline-plan §5). Only entry levels occur in the x28 exports so far. */
const levels: Record<string, Seniority> = { JUNIOR: 'junior', INTERN: 'intern', TRAINEE: 'trainee', ASSISTANT: 'assistant' };
const IGNORED_TAG_TYPES = new Set(['EDUCATION']);

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The same object with lower-case keys (one level), so that `workQuota` and `workquota` read alike. */
const lower = (value: Json): Json => Object.fromEntries(Object.entries(value).map(([key, item]) => [key.toLowerCase(), item]));
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
const id = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
const list = (value: unknown) => Array.isArray(value) ? value.filter(isObject).map(lower) : [];
/** `2026-01-02 10:00:00.123 UTC` (the archive) and ISO strings both give an ISO timestamp, or null. */
const timestamp = (value: unknown) => {
  const raw = text(value)?.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?) ?UTC$/, '$1T$2Z') ?? null;
  return raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw).toISOString() : null;
};
const percent = (value: unknown) => {
  const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number >= 0 && number <= 100 ? number : null;
};

export function adaptX28(source: unknown): AdaptResult {
  if (!isObject(source)) return { job: null, errors: ['not an object'] };
  const record = lower(source);
  const errors: string[] = [];
  const warnings: string[] = [];
  const externalId = id(record.id);
  const title = text(record.title);
  const createdAt = timestamp(record.created);
  const company = isObject(record.company) ? lower(record.company) : null;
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
  for (const place of list(record.geolocations ?? record.locations)) {
    const country = text(place.country)?.toUpperCase();
    const canton = country === 'LI' ? 'LI' : text(place.province)?.toUpperCase();
    if (canton) cantons.push(canton);
    else warnings.push('a geolocation without canton');
  }

  const tags: X28Tag[] = [];
  list(record.metadata).forEach((item, position) => {
    if (typeof item.type === 'string' && IGNORED_TAG_TYPES.has(item.type)) return;
    const type = x28TagTypes.find(known => known === item.type);
    const tagId = id(item.id);
    const name = text(item.name);
    if (!type || !tagId || !name) {
      warnings.push(`tag ${String(item.type)}:${String(item.id)} skipped`);
      return;
    }
    tags.push({ type, id: tagId, name, phrase: text(item.phrase), level: text(item.level), position });
  });

  const seniority = text(record.seniority)?.toUpperCase() ?? null;
  const sample = samples.find(known => known === record.sample) ?? null;
  // The first sample sends the text as plain text, the archive as HTML.
  const body = typeof record.plaincontent === 'string' ? record.plaincontent : typeof record.content === 'string' ? htmlToText(record.content) : '';
  // The archive's `deleted` is the date the posting closed; the first sample's is a flag.
  const closedAt = typeof record.deleted === 'string' ? timestamp(record.deleted) : null;
  const language = text(record.language)?.toLowerCase();
  return {
    job: {
      externalId,
      id: `x28:${externalId}`,
      title,
      url: text(record.url),
      createdAt,
      updatedAt: timestamp(record.updated),
      deleted: record.deleted === true,
      closedAt,
      language: language && !['undefined', 'null', 'none'].includes(language) ? language : null,
      sample,
      seniority,
      level: seniority ? levels[seniority] ?? null : null,
      junior: seniority && levels[seniority] ? true : null,
      text: body,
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

/**
 * The postings of an x28 export, from its text: a JSON array, an object with the postings under `jobs` or `items`,
 * a single posting, or one JSON object per line (JSON Lines, the archive's shape).
 */
export function parseX28Records(content: string): unknown[] {
  const trimmed = content.replace(/^﻿/, '').trim();
  if (!trimmed) throw new Error('The file is empty.');
  let whole: unknown;
  try { whole = JSON.parse(trimmed); } catch { whole = undefined; }
  if (Array.isArray(whole)) return whole;
  if (isObject(whole)) {
    for (const key of ['jobs', 'items']) if (Array.isArray(whole[key])) return whole[key] as unknown[];
    if ('id' in whole && 'title' in whole) return [whole];
    throw new Error('An x28 file must hold a JSON array of postings, an object with a "jobs" or "items" array, or one posting per line.');
  }
  const records: unknown[] = [];
  trimmed.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    try { records.push(JSON.parse(line)); } catch { throw new Error(`Line ${index + 1} is not valid JSON, and the file is not one JSON document either.`); }
  });
  return records;
}

/** Reads an x28 export file (see parseX28Records for the shapes). */
export async function readX28File(path: string): Promise<unknown[]> {
  return parseX28Records(await readFile(path, 'utf8'));
}
