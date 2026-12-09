// Entry-level keywords (config/entry-level.csv, docs/data-model.md §4). They feed step 4 of the entry_level
// decision order in lib/pipeline/resolve.ts; the AI answer and the experience rule come first.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseCsv } from '../../taxonomy/csv';
import { normalize } from '../../taxonomy/normalize';

/** Normalised terms. */
export type EntryTerms = { entryTitle: string[]; seniorTitle: string[]; entryText: string[] };

export function entryTerms(rows: Record<string, string>[]): EntryTerms {
  const terms: EntryTerms = { entryTitle: [], seniorTitle: [], entryText: [] };
  for (const row of rows) {
    const term = normalize(row.term ?? '');
    const key = row.kind === 'senior' && row.where === 'title' ? 'seniorTitle'
      : row.kind === 'entry' && row.where === 'title' ? 'entryTitle'
        : row.kind === 'entry' && row.where === 'text' ? 'entryText' : null;
    if (!term || !key) throw new Error(`entry-level.csv: unusable row ${JSON.stringify(row)}`);
    terms[key].push(term);
  }
  return terms;
}

export async function readEntryTerms(directory = resolve('config')) {
  return entryTerms(parseCsv(await readFile(join(directory, 'entry-level.csv'), 'utf8')));
}

const has = (text: string, terms: string[]) => {
  const padded = ` ${normalize(text)} `;
  return terms.some(term => padded.includes(` ${term} `));
};

/** A senior keyword in the title wins over an entry keyword. */
export function titleSignal(title: string, terms: EntryTerms): 'senior' | 'entry' | null {
  if (has(title, terms.seniorTitle)) return 'senior';
  return has(title, terms.entryTitle) ? 'entry' : null;
}

export const textSignal = (text: string | null, terms: EntryTerms) => Boolean(text) && has(text!, terms.entryText);
