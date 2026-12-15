'use server';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { exclusionReasons } from '../../../lib/domain/vocabulary';
import { downloadHeadcount } from '../../../lib/pipeline/headcount-download';
import { loadPortion } from '../../../lib/pipeline/headcount-load';
import { setMark } from '../../../lib/pipeline/marks';
import { runTask, startTask } from '../../../lib/pipeline/tasks';
import { HEADCOUNT_SOURCE } from '../../../lib/sources/headcountlabs/adapter';
import { HEADCOUNT_TITLE_GROUPS } from '../../../lib/sources/headcountlabs/client';

const PAGE = '/quality?add=headcount';
const shown = ['Headcount Labs', 'The free', 'The download', 'The portion', 'No downloaded', 'A load of', 'Reference data', 'Give the employer', 'Choose a'];
const message = (error: unknown) => {
  if (error instanceof Error && shown.some(prefix => error.message.startsWith(prefix))) return error.message;
  console.error('Headcount Labs step failed:', error instanceof Error ? error.message : error);
  return 'The request failed. Check the server log.';
};
const failed = (error: unknown) => `${PAGE}&error=${encodeURIComponent(message(error))}`;

/** Starts the download (all of it, or `pages` requests) and answers at once; the page follows it. */
export async function downloadPostings(form: FormData) {
  await requireEditor();
  let target: string;
  try {
    const key = process.env.HEADCOUNT_LABSAPI_KEY;
    if (!key) throw new Error('Headcount Labs needs HEADCOUNT_LABSAPI_KEY in .env.local.');
    const maxPages = Number(form.get('pages')) || undefined;
    const db = await database();
    const task = await startTask(db, 'fetch', { total: maxPages ?? HEADCOUNT_TITLE_GROUPS.length, retry: PAGE });
    after(() => runTask(db, task, async progress => {
      const result = await downloadHeadcount(db, { key, maxPages, onProgress: maxPages ? undefined : done => progress(done) });
      if (result.error && !result.received) throw new Error(result.error);
      return `${PAGE}&fetched=${result.received}&requests=${result.requests}${result.error ? `&error=${encodeURIComponent(result.error)}` : ''}`;
    }, message));
    target = `/quality?task=${task.id}`;
  } catch (error) {
    target = failed(error);
  }
  redirect(target);
}

export async function loadPostings(form: FormData) {
  await requireEditor();
  let target: string;
  try {
    const size = Number(form.get('n'));
    if (!Number.isInteger(size) || size < 0) throw new Error('The portion must be a whole number of 0 or more.');
    const db = await database();
    const task = await startTask(db, 'load', { total: null, retry: `${PAGE}&n=${size}` });
    after(() => runTask(db, task, async () => `/quality?done=loaded&n=${await loadPortion(db, size)}&source=${HEADCOUNT_SOURCE}`, message));
    target = `/quality?task=${task.id}`;
  } catch (error) {
    target = failed(error);
  }
  redirect(target);
}

export async function markEmployer(form: FormData) {
  await requireEditor();
  let target = `${PAGE}#marks`;
  try {
    const reason = exclusionReasons.find(item => item === form.get('reason'));
    if (!reason) throw new Error('Choose a reason.');
    await setMark(await database(), String(form.get('name') ?? ''), reason, form.get('active') === '1');
  } catch (error) {
    target = failed(error);
  }
  redirect(target);
}
