// What an uploaded file would do, shown before the editor confirms, and the load after it (docs/quality-page-plan.md).
// A table goes through the CSV connector with its column matching; an x28 export goes through x28's own loader, which
// keeps its tags; postings fetched from TechMap go through its adapter. Nothing is written by the review.

import { refreshStatistics, type Connection } from '../data/db';
import { readPlaceLookup } from '../sources/csv/lookup';
import { adaptTechmap } from '../sources/techmap/adapter';
import { TECHMAP_SOURCE } from '../sources/techmap/client';
import { parseX28Records } from '../sources/x28/adapter';
import { adaptPlan, reviewUpload, type CsvPlan } from './csv-ingest';
import { ingestX28, previewX28 } from './load';
import { ingestJobs, previewJobs } from './load-generic';
import { isBeginnerFile } from './techmap-pull';
import { applyMarks } from './marks';
import type { Upload } from './uploads';

async function techmap(db: Connection, upload: Upload) {
  const adapted = adaptTechmap(JSON.parse(upload.content), { source: TECHMAP_SOURCE, lookup: await readPlaceLookup(db) });
  return { adapted, options: { input: upload.file_name, beginnersOnly: isBeginnerFile(upload.file_name), profile: { name: 'TechMap', kind: 'api' as const, itOnly: false } } };
}

export async function reviewFile(db: Connection, upload: Upload) {
  if (upload.format === 'table') return reviewUpload(db, upload);
  try {
    if (upload.format === 'techmap') {
      const { adapted, options } = await techmap(db, upload);
      return { plan: null, preview: await previewJobs(db, TECHMAP_SOURCE, adapted, options), error: null };
    }
    return { plan: null, preview: await previewX28(db, parseX28Records(upload.content), { input: upload.file_name }), error: null };
  } catch (error) {
    return { plan: null, preview: null, error: error instanceof Error ? error.message : 'The file could not be read.' };
  }
}

/** Loads the confirmed file and says how many jobs are new. `plan` is the column matching of a table. */
export async function loadUpload(db: Connection, upload: Upload, plan: CsvPlan | null) {
  const fetched = upload.format === 'techmap' ? await techmap(db, upload) : null;
  const result = fetched
    ? await ingestJobs(db, TECHMAP_SOURCE, fetched.adapted, fetched.options)
    : upload.format === 'x28' || !plan
    ? await ingestX28(db, parseX28Records(upload.content), { input: upload.file_name })
    : await ingestJobs(db, upload.source, await adaptPlan(db, plan, upload.source), {
      input: upload.file_name,
      profile: { name: upload.name, itOnly: upload.it_only, delimiter: plan.table.delimiter, mapping: plan.mapping as Record<string, string> },
    });
  // x28 has its own loader: the marks on employers are applied here for every kind of file.
  await applyMarks(db);
  await refreshStatistics(db);
  return result.report.intake.new + result.report.intake.to_check;
}
