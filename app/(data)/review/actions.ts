'use server';
import { redirect } from 'next/navigation';
import { requireEditor, staffSession } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { readReviewForm, reviewSample, saveReview } from '../../../lib/pipeline/review';

const shown = ['Not a valid value', 'Unknown posting', 'The posting changed'];

/** Stores the reviewer's verdicts for one posting and opens the next posting they have not checked. */
export async function saveSpotCheck(form: FormData) {
  await requireEditor();
  const session = await staffSession();
  if (!session) throw new Error('Editor access is required.');
  const jobId = String(form.get('job') ?? '');
  let target: string;
  try {
    const db = await database();
    const entries = new Map<string, string[]>();
    for (const [name, value] of form.entries()) {
      if (typeof value !== 'string') continue;
      entries.set(name, [...(entries.get(name) ?? []), value]);
    }
    await saveReview(db, jobId, session.id, await readReviewForm(db, entries));
    const next = (await reviewSample(db, session.id)).entries.find(entry => !entry.reviewed);
    target = next ? `/review?job=${encodeURIComponent(next.job_id)}&saved=${encodeURIComponent(jobId)}` : '/review?done=1';
  } catch (error) {
    const message = error instanceof Error && shown.some(prefix => error.message.startsWith(prefix)) ? error.message : 'Saving failed. Check the server log.';
    if (!shown.some(prefix => message.startsWith(prefix))) console.error('Spot check not saved:', error);
    target = `/review?job=${encodeURIComponent(jobId)}&error=${encodeURIComponent(message)}`;
  }
  redirect(target);
}
