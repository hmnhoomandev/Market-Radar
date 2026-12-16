// Title rules of the intake gate (config/it-titles.csv, docs/data-pipeline-plan.md §6): a cheap look at the job title
// that throws out what is clearly not IT before anything is stored or sent to the AI.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseCsv } from '../../taxonomy/csv';
import { normalize } from '../../taxonomy/normalize';

type Term = { term: string; match: 'word' | 'stem' };
/** Normalised terms. */
export type TitleRules = { it: Term[]; nonIt: Term[]; alwaysIt: Term[] };

export function titleRules(rows: Record<string, string>[]): TitleRules {
  const rules: TitleRules = { it: [], nonIt: [], alwaysIt: [] };
  for (const row of rows) {
    const term = normalize(row.term ?? '');
    const kind = row.kind === 'it' ? 'it' : row.kind === 'non_it' ? 'nonIt' : row.kind === 'always_it' ? 'alwaysIt' : null;
    if (!term || !kind || (row.match !== 'word' && row.match !== 'stem')) throw new Error(`it-titles.csv: unusable row ${JSON.stringify(row)}`);
    rules[kind].push({ term, match: row.match });
  }
  return rules;
}

export async function readTitleRules(directory = resolve('config')) {
  return titleRules(parseCsv(await readFile(join(directory, 'it-titles.csv'), 'utf8')));
}

const found = (padded: string, terms: Term[]) => terms.find(({ term, match }) => padded.includes(match === 'word' ? ` ${term} ` : term))?.term ?? null;

/** True when the team has decided that such a title is an IT job, whatever the AI says. */
export const alwaysIt = (title: string, rules: TitleRules) => found(` ${normalize(title)} `, rules.alwaysIt) !== null;

export type TitleVerdict = { verdict: 'it' | 'not_it' | 'unsure'; term: string | null };

/**
 * An IT term and no non-IT term: `it`. A non-IT term and no IT term: `not_it`, with the term as the reason.
 * Both, or neither: `unsure`, which passes the gate.
 */
export function classifyTitle(title: string, rules: TitleRules): TitleVerdict {
  const padded = ` ${normalize(title)} `;
  const always = found(padded, rules.alwaysIt);
  if (always) return { verdict: 'it', term: always };
  const it = found(padded, rules.it);
  const nonIt = found(padded, rules.nonIt);
  if (it && !nonIt) return { verdict: 'it', term: it };
  if (nonIt && !it) return { verdict: 'not_it', term: nonIt };
  return { verdict: 'unsure', term: null };
}
