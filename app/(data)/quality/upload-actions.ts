'use server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { adaptPlan, planCsv, readProfile } from '../../../lib/pipeline/csv-ingest';
import { ingestJobs } from '../../../lib/pipeline/load-generic';
import { deleteUpload, MAX_UPLOAD_BYTES, readUpload, saveMapping, SOURCE_NAME, storeUpload } from '../../../lib/pipeline/uploads';
import { csvFields, type CsvMapping } from '../../../lib/sources/csv/adapter';

// Messages that were written for the editor; any other error is only logged.
const shown = ['Match a column', 'No valid postings', 'A source name', 'A load of', 'Reference data', 'The file', 'Choose a CSV', 'That file', 'Invalid as-of'];
const failure = (error: unknown) => {
  if (!(error instanceof Error) || !shown.some(prefix => error.message.startsWith(prefix))) console.error('Upload failed:', error);
  return error instanceof Error && shown.some(prefix => error.message.startsWith(prefix)) ? error.message : 'The file could not be processed. Check the server log.';
};

/** UTF-8 first; a file saved by Excel in Western European encoding is read as windows-1252. */
function decode(bytes: ArrayBuffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const mappingOf = (form: FormData): CsvMapping => Object.fromEntries(csvFields.flatMap(field => {
  const column = String(form.get(`map_${field}`) ?? '');
  return column ? [[field, column]] : [];
}));

export async function startUpload(form: FormData) {
  await requireEditor();
  let target = '/quality';
  try {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) throw new Error('Choose a CSV file first.');
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 20 MB. Split it, or load it with `npm run pipeline -- ingest csv`.');
    const source = String(form.get('source') ?? '').trim().toLowerCase();
    if (!SOURCE_NAME.test(source)) throw new Error('A source name is 2 to 32 characters: lowercase letters, digits, - or _, starting with a letter.');
    const db = await database();
    const profile = await readProfile(db, source);
    const name = String(form.get('name') ?? '').trim() || profile?.name || source;
    const itOnly = profile ? profile.it_only : form.get('it_only') === 'on';
    const id = await storeUpload(db, { source, name, itOnly, fileName: file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 100), content: decode(await file.arrayBuffer()) });
    target = `/quality?upload=${id}#upload`;
  } catch (error) {
    target = '/quality?error=' + encodeURIComponent(failure(error)) + '#upload';
  }
  redirect(target);
}

async function applyChoices(id: string, form: FormData) {
  const db = await database();
  const upload = await readUpload(db, id);
  if (!upload) throw new Error('That file is gone: uploads are kept for a day. Send it again.');
  const name = String(form.get('name') ?? '').trim() || upload.name;
  const itOnly = form.get('it_only') === 'on';
  const mapping = mappingOf(form);
  const plan = await planCsv(db, upload.content, { source: upload.source, mapping, delimiter: String(form.get('delimiter') ?? '') || undefined });
  await db.query('UPDATE radar_uploads SET name = $2, it_only = $3 WHERE id = $1', [id, name, itOnly]);
  await saveMapping(db, id, plan.mapping, plan.table.delimiter);
  return { db, upload: { ...upload, name, it_only: itOnly }, plan };
}

export async function updateUpload(form: FormData) {
  await requireEditor();
  const id = String(form.get('id') ?? '');
  let target = `/quality?upload=${id}#upload`;
  try { await applyChoices(id, form); }
  catch (error) { target = '/quality?error=' + encodeURIComponent(failure(error)) + `&upload=${id}#upload`; }
  redirect(target);
}

export async function confirmUpload(form: FormData) {
  await requireEditor();
  const id = String(form.get('id') ?? '');
  let target: string;
  try {
    const { db, upload, plan } = await applyChoices(id, form);
    const adapted = await adaptPlan(db, plan, upload.source);
    const result = await ingestJobs(db, upload.source, adapted, {
      input: upload.file_name,
      profile: { name: upload.name, itOnly: upload.it_only, delimiter: plan.table.delimiter, mapping: plan.mapping as Record<string, string> },
    });
    await deleteUpload(db, id);
    target = `/quality?done=loaded&n=${result.report.intake.new + result.report.intake.to_check}&source=${upload.source}`;
  } catch (error) {
    target = '/quality?error=' + encodeURIComponent(failure(error)) + `&upload=${id}#upload`;
  }
  redirect(target);
}

export async function cancelUpload(form: FormData) {
  await requireEditor();
  await deleteUpload(await database(), String(form.get('id') ?? ''));
  redirect('/quality');
}
