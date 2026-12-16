'use server';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { planCsv, readProfile } from '../../../lib/pipeline/csv-ingest';
import { runTask, startTask } from '../../../lib/pipeline/tasks';
import { loadUpload } from '../../../lib/pipeline/upload-review';
import { deleteUpload, MAX_UPLOAD_BYTES, readUpload, saveMapping, SOURCE_NAME, storeUpload } from '../../../lib/pipeline/uploads';
import { csvFields, type CsvMapping } from '../../../lib/sources/csv/adapter';
import { readDataFile } from '../../../lib/sources/file/read';

// Messages that were written for the editor; any other error is only logged.
const shown = ['Match a column', 'No valid', 'A source name', 'A load of', 'An x28', 'Reference data', 'The file', 'The old XLS', 'Choose a', 'That file', 'Line ', 'Invalid as-of', 'The load'];
const failure = (error: unknown) => {
  if (!(error instanceof Error) || !shown.some(prefix => error.message.startsWith(prefix))) console.error('Upload failed:', error);
  return error instanceof Error && shown.some(prefix => error.message.startsWith(prefix)) ? error.message : 'The file could not be processed. Check the server log.';
};

const mappingOf = (form: FormData): CsvMapping => Object.fromEntries(csvFields.flatMap(field => {
  const column = String(form.get(`map_${field}`) ?? '');
  return column ? [[field, column]] : [];
}));

export async function startUpload(form: FormData) {
  await requireEditor();
  let target = '/quality';
  try {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) throw new Error('Choose a file first.');
    if (file.size > MAX_UPLOAD_BYTES) throw new Error('That file is larger than 20 MB. Split it, or load it with `npm run pipeline -- ingest csv`.');
    const data = readDataFile(file.name, new Uint8Array(await file.arrayBuffer()));
    // An x28 export is known by what it holds, whatever was typed as its source.
    const source = data.format === 'x28' ? 'x28' : String(form.get('source') ?? '').trim().toLowerCase();
    if (!SOURCE_NAME.test(source)) throw new Error('A source name is 2 to 32 characters: lowercase letters, digits, - or _, starting with a letter.');
    if (data.format === 'table' && source === 'x28') throw new Error('That file is not an x28 export. Give the new data a source name of its own.');
    const db = await database();
    const profile = await readProfile(db, source);
    const name = data.format === 'x28' ? 'x28' : String(form.get('name') ?? '').trim() || profile?.name || source;
    const itOnly = data.format === 'table' && (profile ? profile.it_only : form.get('it_only') === 'on');
    const id = await storeUpload(db, { source, name, itOnly, fileName: file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 100), ...data });
    target = `/quality?upload=${id}`;
  } catch (error) {
    const source = String(form.get('source') ?? '').trim().toLowerCase();
    target = `/quality?add=file${SOURCE_NAME.test(source) ? `&source=${source}` : ''}&error=${encodeURIComponent(failure(error))}`;
  }
  redirect(target);
}

async function applyChoices(id: string, form: FormData) {
  const db = await database();
  const upload = await readUpload(db, id);
  if (!upload) throw new Error('That file is gone: uploads are kept for a day. Send it again.');
  if (upload.format !== 'table') return { db, upload, plan: null };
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
  let target = `/quality?upload=${id}`;
  try { await applyChoices(id, form); }
  catch (error) { target = '/quality?error=' + encodeURIComponent(failure(error)) + `&upload=${id}`; }
  redirect(target);
}

export async function confirmUpload(form: FormData) {
  await requireEditor();
  const id = String(form.get('id') ?? '');
  let target: string;
  try {
    const { db, upload, plan } = await applyChoices(id, form);
    const task = await startTask(db, 'load', { total: null, retry: `/quality?upload=${id}` });
    after(() => runTask(db, task, async () => {
      const added = await loadUpload(db, upload, plan);
      await deleteUpload(db, id);
      return `/quality?done=loaded&n=${added}&source=${upload.source}`;
    }, failure));
    target = `/quality?task=${task.id}`;
  } catch (error) {
    target = '/quality?error=' + encodeURIComponent(failure(error)) + `&upload=${id}`;
  }
  redirect(target);
}

export async function cancelUpload(form: FormData) {
  await requireEditor();
  await deleteUpload(await database(), String(form.get('id') ?? ''));
  redirect('/quality');
}
