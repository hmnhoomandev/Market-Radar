// What an uploaded file is, and the form in which it waits for the editor's confirmation (lib/pipeline/uploads.ts):
// an x28 export keeps its postings as JSON Lines and needs no column matching; everything else becomes a table the CSV
// connector reads. Only the postings are kept: whatever a file holds around them (an export's session token, say) and
// any field whose name says it is a secret are left out.

import { sniffDelimiter } from '../csv/adapter';
import { htmlToText } from '../html';
import { adaptX28, parseX28Records } from '../x28/adapter';
import { readXlsx } from './xlsx';

export type FileContent = { format: 'table' | 'x28'; content: string; delimiter: string | null };

const MAX_ROWS = 20_000;
const secret = /token|session|cookie|password|passwd|secret|authorization|api_?key/i;
type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** UTF-8 first; Excel also saves "Unicode text" as UTF-16 and, in Western Europe, CSV as windows-1252. */
export function decodeText(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const quote = (value: string) => (/[",\n\r\t;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** A header row and its rows as comma-separated text; empty and repeated column names get one of their own. */
function table(header: string[], rows: string[][]): FileContent {
  if (!rows.length) throw new Error('The file has a header but no rows.');
  if (rows.length > MAX_ROWS) throw new Error(`The file has more than ${MAX_ROWS} rows. Split it.`);
  const seen = new Map<string, number>();
  const names = header.map((name, index) => {
    const base = name.trim() || `column ${index + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count > 1 ? `${base} (${count})` : base;
  });
  const content = [names, ...rows.map(row => names.map((_, index) => row[index] ?? ''))].map(row => row.map(quote).join(',')).join('\n') + '\n';
  return { format: 'table', content, delimiter: ',' };
}

/** One JSON posting as cells: a nested object gives `company.name`; a list gives its values side by side. */
function flatten(value: unknown, path: string, cells: Map<string, string[]>, depth = 0) {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) { for (const item of value) flatten(item, path, cells, depth); return; }
  if (isObject(value)) {
    if (depth > 3) return;
    for (const [key, item] of Object.entries(value)) if (!secret.test(key)) flatten(item, path ? `${path}.${key}` : key, cells, depth + 1);
    return;
  }
  const text = String(value);
  const clean = /<\/?(p|br|li|ul|ol|div|h\d|strong)\b[^>]*>/i.test(text) ? htmlToText(text) : text;
  if (!clean.trim()) return;
  const list = cells.get(path) ?? [];
  if (!list.includes(clean)) cells.set(path, [...list, clean]);
}

/** The postings of a JSON file: an array, an object that holds one, or one object per line. */
function jsonRecords(text: string): unknown[] {
  let whole: unknown;
  try { whole = JSON.parse(text); } catch { whole = undefined; }
  if (Array.isArray(whole)) return whole;
  if (isObject(whole)) {
    // The longest list of objects, one level down, is the list of postings.
    const lists = Object.values(whole).flatMap(item => Array.isArray(item) ? [item] : isObject(item) ? Object.values(item).filter(Array.isArray) : [])
      .filter(list => list.length && isObject(list[0])).sort((a, b) => b.length - a.length);
    return lists[0] ?? [whole];
  }
  return parseX28Records(text);
}

/** True when the records are x28 postings: most of the first ones can be read by the x28 adapter and carry its tags or places. */
function looksLikeX28(records: unknown[]) {
  const sample = records.slice(0, 20);
  const fits = sample.filter(record => isObject(record) && adaptX28(record).job !== null
    && Object.keys(record).some(key => ['metadata', 'geolocations', 'plaincontent', 'workquota'].includes(key.toLowerCase())));
  return sample.length > 0 && fits.length > sample.length / 2;
}

function fromJson(text: string): FileContent {
  const records = jsonRecords(text).filter(isObject);
  if (!records.length) throw new Error('The file holds no postings.');
  if (looksLikeX28(records)) {
    const postings = records.filter(record => Object.keys(record).some(key => ['id', 'title', 'company'].includes(key.toLowerCase())))
      .map(record => Object.fromEntries(Object.entries(record).filter(([key]) => !secret.test(key))));
    return { format: 'x28', content: postings.map(record => JSON.stringify(record)).join('\n'), delimiter: null };
  }
  const rows = records.map(record => {
    const cells = new Map<string, string[]>();
    flatten(record, '', cells);
    return cells;
  });
  const header = [...new Set(rows.flatMap(row => [...row.keys()]))].slice(0, 200);
  return table(header, rows.map(row => header.map(name => row.get(name)?.join(' | ') ?? '')));
}

/** Reads an uploaded file by what it holds, with the name only as a hint. */
export function readDataFile(fileName: string, bytes: Uint8Array): FileContent {
  const extension = fileName.toLowerCase().split('.').at(-1) ?? '';
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (extension === 'xls' && !zip) throw new Error('The old XLS format is not read. Save the file in Excel as .xlsx or CSV.');
  if (zip) {
    const [header, ...rows] = readXlsx(Buffer.from(bytes));
    if (!header) throw new Error('The file holds no rows.');
    return table(header, rows);
  }
  const text = decodeText(bytes);
  if (!text.trim()) throw new Error('The file is empty.');
  if (extension === 'json' || extension === 'jsonl' || extension === 'ndjson' || /^\s*[[{]/.test(text)) return fromJson(text.trim());
  return { format: 'table', content: text, delimiter: sniffDelimiter(text) };
}
