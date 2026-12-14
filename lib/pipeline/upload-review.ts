// What an uploaded file would do, shown before the editor confirms, and the load after it (docs/quality-page-plan.md).
// A table goes through the CSV connector with its column matching; an x28 export goes through x28's own loader, which
// keeps its tags. Nothing is written by the review.

import { refreshStatistics, type Connection } from '../data/db';
import { parseX28Records } from '../sources/x28/adapter';
import { adaptPlan, reviewUpload, type CsvPlan } from './csv-ingest';
import { ingestX28, previewX28 } from './load';
import { ingestJobs } from './load-generic';
import type { Upload } from './uploads';

export async function reviewFile(db: Connection, upload: Upload) {
  if (upload.format !== 'x28') return reviewUpload(db, upload);
  try {
    return { plan: null, preview: await previewX28(db, parseX28Records(upload.content), { input: upload.file_name }), error: null };
  } catch (error) {
    return { plan: null, preview: null, error: error instanceof Error ? error.message : 'The file could not be read.' };
  }
}

/** Loads the confirmed file and says how many jobs are new. `plan` is the column matching of a table. */
export async function loadUpload(db: Connection, upload: Upload, plan: CsvPlan | null) {
  const result = upload.format === 'x28' || !plan
    ? await ingestX28(db, parseX28Records(upload.content), { input: upload.file_name })
    : await ingestJobs(db, upload.source, await adaptPlan(db, plan, upload.source), {
      input: upload.file_name,
      profile: { name: upload.name, itOnly: upload.it_only, delimiter: plan.table.delimiter, mapping: plan.mapping as Record<string, string> },
    });
  await refreshStatistics(db);
  return result.report.intake.new + result.report.intake.to_check;
}
