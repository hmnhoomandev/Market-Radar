// A CSV file on its way into the pipeline, for the command line and for the upload on the sources page: read the table,
// find the column matching (saved for the source, else guessed from the column names), adapt the rows. Nothing is written here.

import type { Connection } from '../data/db';
import type { Adapted } from '../sources/canonical';
import { adaptCsv, guessMapping, readCsvTable, requiredFields, type CsvMapping, type CsvTable } from '../sources/csv/adapter';
import { readPlaceLookup } from '../sources/csv/lookup';

export type StoredProfile = { source: string; name: string; kind: 'file' | 'api'; it_only: boolean; delimiter: string | null; mapping: CsvMapping };

export async function readProfile(db: Connection, source: string) {
  return (await db.query<StoredProfile>('SELECT source, name, kind, it_only, delimiter, mapping FROM radar_source_profiles WHERE source = $1', [source])).rows[0] ?? null;
}

export type CsvPlan = {
  table: CsvTable;
  mapping: CsvMapping;
  /** Where the matching came from: the one saved for the source, columns matched by name, or the one given. */
  from: 'saved' | 'guessed' | 'given';
  /** Required fields that still have no column. */
  missing: string[];
};

/** The saved matching is used while the file still has its columns and the required fields are covered; otherwise the names are matched again. */
export async function planCsv(db: Connection, content: string, options: { source: string; mapping?: CsvMapping; delimiter?: string }): Promise<CsvPlan> {
  const profile = await readProfile(db, options.source);
  const table = readCsvTable(content, options.delimiter ?? profile?.delimiter ?? undefined);
  const present = (mapping: CsvMapping): CsvMapping => Object.fromEntries(Object.entries(mapping).filter(([, column]) => column && table.headers.includes(column)));
  let mapping: CsvMapping;
  let from: CsvPlan['from'];
  if (options.mapping) { mapping = present(options.mapping); from = 'given'; }
  else {
    const saved = present(profile?.mapping ?? {});
    if (requiredFields.every(field => saved[field])) { mapping = saved; from = 'saved'; }
    else { mapping = { ...guessMapping(table.headers), ...saved }; from = 'guessed'; }
  }
  return { table, mapping, from, missing: requiredFields.filter(field => !mapping[field]) };
}

export async function adaptPlan(db: Connection, plan: CsvPlan, source: string, configDirectory?: string): Promise<Adapted> {
  return adaptCsv(plan.table, { source, mapping: plan.mapping, lookup: await readPlaceLookup(db, configDirectory) });
}

/** What an upload on the sources page shows before the editor confirms: the matching, and what a load would do. Writes nothing. */
export async function reviewUpload(db: Connection, upload: { source: string; content: string; delimiter: string | null; mapping: CsvMapping | null; file_name: string }) {
  const given = upload.mapping && Object.keys(upload.mapping).length ? upload.mapping : undefined;
  const plan = await planCsv(db, upload.content, { source: upload.source, mapping: given, delimiter: upload.delimiter ?? undefined });
  if (plan.missing.length) return { plan, preview: null, error: null };
  try {
    const adapted = await adaptPlan(db, plan, upload.source);
    const { previewJobs } = await import('./load-generic');
    return { plan, preview: await previewJobs(db, upload.source, adapted, { input: upload.file_name }), error: null };
  } catch (error) {
    return { plan, preview: null, error: error instanceof Error ? error.message : 'The file could not be read.' };
  }
}
