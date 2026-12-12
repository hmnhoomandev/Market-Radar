// The CSV connector (docs/data-pipeline-plan.md §10): a file from any provider whose columns are matched to our fields.
// The match is guessed from the column names the first time and saved per source (radar_source_profiles), so the next
// file of the same provider loads without questions. It reshapes and validates; the intake gate decides what is kept.

import { parseCsv } from '../../taxonomy/csv';
import { normalize } from '../../taxonomy/normalize';
import { companyId, fallbackId, levelFromWord, type Adapted, type CanonicalJob } from '../canonical';

export const csvFields = ['id', 'title', 'company', 'created', 'text', 'url', 'place', 'workload', 'level', 'language', 'closed', 'uid'] as const;
export type CsvField = typeof csvFields[number];
/** Our field → the file's column. */
export type CsvMapping = Partial<Record<CsvField, string>>;
export const requiredFields: readonly CsvField[] = ['title', 'company', 'created'];

export const fieldLabels: Record<CsvField, string> = {
  id: 'Id of the posting (optional)', title: 'Title', company: 'Company', created: 'Created date', text: 'Text', url: 'Address of the posting',
  place: 'Place (canton, or a place from config/places.csv)', workload: 'Workload', level: 'Level (optional)', language: 'Language (optional)',
  closed: 'Closing date (optional)', uid: 'CHE number of the company (optional)',
};

/** Column names that usually mean a field, in four languages; compared after normalize(). */
const synonyms: Record<CsvField, string[]> = {
  id: ['id', 'job id', 'jobid', 'reference', 'referenz', 'ref', 'stellen id', 'posting id', 'external id', 'nummer'],
  title: ['title', 'job title', 'jobtitle', 'titel', 'stellentitel', 'stelle', 'position', 'bezeichnung', 'titre', 'intitule', 'titolo', 'posizione', 'name'],
  company: ['company', 'company name', 'firma', 'unternehmen', 'arbeitgeber', 'employer', 'entreprise', 'societe', 'azienda', 'organisation'],
  created: ['created', 'created at', 'date', 'datum', 'publiziert', 'publication date', 'published', 'published at', 'posted', 'posted at', 'publication', 'date de publication', 'data', 'veroeffentlicht', 'veroffentlicht', 'erstellt'],
  text: ['text', 'description', 'beschreibung', 'content', 'inhalt', 'stellenbeschreibung', 'job description', 'plaincontent', 'details', 'descrizione'],
  url: ['url', 'link', 'address', 'adresse', 'job url', 'posting url', 'lien', 'href', 'web'],
  place: ['place', 'ort', 'location', 'standort', 'arbeitsort', 'canton', 'kanton', 'lieu', 'localite', 'luogo', 'city', 'stadt', 'region'],
  workload: ['workload', 'pensum', 'beschaftigungsgrad', 'beschaeftigungsgrad', 'arbeitspensum', 'taux', 'taux d activite', 'percentuale', 'employment', 'fte'],
  level: ['level', 'stufe', 'seniority', 'career level', 'careerlevel', 'karrierestufe', 'erfahrungsstufe', 'niveau', 'livello', 'experience level'],
  language: ['language', 'sprache', 'langue', 'lingua', 'lang'],
  closed: ['closed', 'closed at', 'closing date', 'expires', 'expiry', 'valid through', 'valid until', 'bewerbungsschluss', 'ablaufdatum', 'date de cloture'],
  uid: ['uid', 'che', 'che number', 'uid number', 'company uid', 'unternehmens identifikationsnummer'],
};

/** Matches column names to fields by what they are called; a column is used once, the first field it fits wins in field order. */
export function guessMapping(headers: string[]): CsvMapping {
  const mapping: CsvMapping = {};
  const used = new Set<string>();
  for (const field of csvFields) {
    const column = headers.find(header => !used.has(header) && synonyms[field].includes(normalize(header)));
    if (column) { mapping[field] = column; used.add(column); }
  }
  return mapping;
}

/** The delimiter that splits the header line into the most columns: a comma, a semicolon or a tab. */
export function sniffDelimiter(content: string) {
  const first = content.replace(/^﻿/, '').split(/\r?\n/).find(line => line.trim()) ?? '';
  let best = ',';
  let most = 0;
  for (const candidate of [',', ';', '\t']) {
    let count = 0;
    let quoted = false;
    for (const char of first) { if (char === '"') quoted = !quoted; else if (char === candidate && !quoted) count++; }
    if (count > most) { best = candidate; most = count; }
  }
  return best;
}

export type CsvTable = { delimiter: string; headers: string[]; rows: Record<string, string>[] };

/** Reads the whole file into rows; the first row names the columns. */
export function readCsvTable(content: string, delimiter?: string): CsvTable {
  const chosen = delimiter ?? sniffDelimiter(content);
  const rows = parseCsv(content, { delimiter: chosen, comments: false, strict: false });
  if (!rows.length) throw new Error('The file has a header but no rows.');
  return { delimiter: chosen, headers: Object.keys(rows[0]), rows };
}

/** A date or timestamp as an ISO timestamp, or null: ISO, 24.12.2026 and 24/12/2026 (day first, as written in Switzerland). */
export function parseDate(value: string | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  const swiss = /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(text);
  const iso = swiss ? `${swiss[3]}-${swiss[2].padStart(2, '0')}-${swiss[1].padStart(2, '0')}T${(swiss[4] ?? '12').padStart(2, '0')}:${swiss[5] ?? '00'}:00Z` : text;
  const stamp = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso;
  const time = Date.parse(stamp);
  if (Number.isNaN(time) || !/^\d{4}-/.test(stamp)) return null;
  // A day that does not exist (31.02.) rolls over into the next month: that is a wrong date, not a date.
  const day = /^(\d{4}-\d{2}-\d{2})T[\d:.]+Z$/.exec(stamp)?.[1];
  const result = new Date(time).toISOString();
  return day && result.slice(0, 10) !== day ? null : result;
}

/** "80-100%", "100 %", "80 bis 100", "Vollzeit" → a minimum and a maximum; null for what is not a percentage. */
export function parseWorkload(value: string | undefined): { min: number | null; max: number | null } {
  const text = (value ?? '').toLowerCase().trim();
  if (!text) return { min: null, max: null };
  const numbers = (text.match(/\d{1,3}/g) ?? []).map(Number).filter(number => number >= 0 && number <= 100);
  if (numbers.length === 1) return { min: numbers[0], max: numbers[0] };
  if (numbers.length >= 2) return { min: Math.min(numbers[0], numbers[1]), max: Math.max(numbers[0], numbers[1]) };
  if (/vollzeit|temps plein|tempo pieno|full ?time/.test(text)) return { min: 100, max: 100 };
  return { min: null, max: null };
}

/** Looks a place up: a canton code or name in any language, or a place of config/places.csv. */
export type PlaceLookup = (place: string) => string | null;

export function placeLookup(cantons: { code: string; labels: string[] }[], places: { place: string; canton: string }[]): PlaceLookup {
  const known = new Map<string, string>();
  for (const row of places) known.set(normalize(row.place), row.canton.toUpperCase());
  for (const canton of cantons) {
    known.set(normalize(canton.code), canton.code);
    for (const label of canton.labels) if (label) known.set(normalize(label), canton.code);
  }
  return place => {
    const key = normalize(place.replace(/\b\d{4}\b/g, ' ').replace(/\b(?:ch|switzerland|schweiz|suisse|svizzera)\b/gi, ' '));
    return known.get(key) ?? null;
  };
}

/** The cantons named in a place cell: several places may be separated by a slash, a comma, a semicolon or a bar. */
export function cantonsOf(cell: string | undefined, lookup: PlaceLookup) {
  const cantons: string[] = [];
  const unknown: string[] = [];
  for (const part of (cell ?? '').split(/[/|;]|,(?![^(]*\))/).map(item => item.trim()).filter(Boolean)) {
    const canton = lookup(part) ?? part.split(/\s+/).map(word => lookup(word)).find(Boolean) ?? null;
    if (canton) { if (!cantons.includes(canton)) cantons.push(canton); } else unknown.push(part);
  }
  return { cantons, unknown };
}

const SOURCE_PATTERN = /^[a-z][a-z0-9_-]{1,31}$/;

export type CsvAdaptOptions = { source: string; mapping: CsvMapping; lookup: PlaceLookup };

export function adaptCsv(table: CsvTable, options: CsvAdaptOptions): Adapted {
  const { source, mapping, lookup } = options;
  if (!SOURCE_PATTERN.test(source)) throw new Error('A source name is 2 to 32 letters, digits, - or _, starting with a letter.');
  const missing = requiredFields.filter(field => !mapping[field]);
  if (missing.length) throw new Error(`Match a column to: ${missing.map(field => fieldLabels[field]).join(', ')}.`);
  for (const column of Object.values(mapping)) if (column && !table.headers.includes(column)) throw new Error(`The file has no column "${column}".`);

  const invalid: string[] = [];
  const unknownPlaces = new Map<string, number>();
  const jobs: Adapted['jobs'] = [];
  const cell = (row: Record<string, string>, field: CsvField) => (mapping[field] ? row[mapping[field]!]?.trim() || null : null);
  table.rows.forEach((row, index) => {
    const title = cell(row, 'title');
    const companyName = cell(row, 'company');
    const createdAt = parseDate(cell(row, 'created') ?? undefined);
    const errors: string[] = [];
    if (!title) errors.push('no title');
    if (!companyName) errors.push('no company');
    if (!createdAt) errors.push('no valid created date');
    if (errors.length || !title || !companyName || !createdAt) { invalid.push(`row ${index + 2}: ${errors.join(', ')}`); return; }
    const url = cell(row, 'url');
    const externalId = cell(row, 'id') ?? fallbackId([url, url ? null : title, url ? null : companyName, url ? null : createdAt.slice(0, 10)]);
    const uid = cell(row, 'uid');
    const company = { name: companyName, uid };
    const { cantons, unknown } = cantonsOf(cell(row, 'place') ?? undefined, lookup);
    for (const place of unknown) unknownPlaces.set(place, (unknownPlaces.get(place) ?? 0) + 1);
    const workload = parseWorkload(cell(row, 'workload') ?? undefined);
    const language = cell(row, 'language')?.toLowerCase().slice(0, 2) ?? null;
    jobs.push({
      raw: row,
      job: {
        source, externalId, id: `${source}:${externalId}`, title, url, text: cell(row, 'text') ?? '', createdAt, updatedAt: null,
        closedAt: parseDate(cell(row, 'closed') ?? undefined), language, level: levelFromWord(cell(row, 'level')),
        company: { ...companyId(source, company), name: companyName, uid, agencyFlag: false },
        workloadMin: workload.min, workloadMax: workload.max, cantons,
      } satisfies CanonicalJob,
    });
  });
  const warnings: string[] = [];
  if (unknownPlaces.size) {
    const top = [...unknownPlaces].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([place, count]) => `${place} (${count})`).join(', ');
    warnings.push(`${unknownPlaces.size} places were not recognised and count as "no location": ${top}. Add them to config/places.csv.`);
  }
  return { records: table.rows.length, jobs, invalid, warnings };
}
