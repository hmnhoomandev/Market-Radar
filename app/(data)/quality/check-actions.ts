'use server';
import { redirect } from 'next/navigation';
import { requireEditor, staffSession } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { readReviewForm, type CheckMode } from '../../../lib/pipeline/review';
import { pickPostings, saveCheck } from '../../../lib/pipeline/spot-check';

const shown = ['Not a valid value', 'Unknown posting', 'The posting changed'];
const modeOf = (value: unknown): CheckMode => (value === 'doubtful' || value === 'search' ? value : 'random');
const checkHref = (mode: CheckMode, ids: string[], at: number) => `/quality?${new URLSearchParams({ tab: 'quality', check: mode, ids: ids.join(','), at: String(at) })}`;

/** Picks the postings of a new check and opens the first. */
export async function startCheck(form: FormData) {
  await requireEditor();
  const mode = form.get('mode') === 'doubtful' ? 'doubtful' : 'random';
  const source = String(form.get('source') ?? '') || null;
  const ids = await pickPostings(await database(), mode, source);
  redirect(ids.length ? checkHref(mode, ids, 0)
    : `/quality?tab=quality&error=${encodeURIComponent(mode === 'doubtful' ? 'No doubtful posting is left to check.' : 'No unchecked posting is left.')}`);
}

/** Stores the verdicts on one posting, with their corrections, and opens the next one or the result. */
export async function saveAnswer(form: FormData) {
  await requireEditor();
  const session = await staffSession();
  if (!session) throw new Error('Editor access is required.');
  const mode = modeOf(form.get('mode'));
  const ids = String(form.get('ids') ?? '').split(',').filter(Boolean);
  const at = Math.max(0, Math.min(Number(form.get('at')) || 0, ids.length - 1));
  let target: string;
  try {
    const db = await database();
    const entries = new Map<string, string[]>();
    for (const [name, value] of form.entries()) {
      if (typeof value === 'string') entries.set(name, [...(entries.get(name) ?? []), value]);
    }
    await saveCheck(db, ids[at], session.id, await readReviewForm(db, entries), mode);
    target = at + 1 < ids.length ? checkHref(mode, ids, at + 1) : `/quality?${new URLSearchParams({ tab: 'quality', done: 'check', ids: ids.join(',') })}`;
  } catch (error) {
    const known = error instanceof Error && shown.some(prefix => error.message.startsWith(prefix));
    if (!known) console.error('Check not saved:', error);
    target = `${checkHref(mode, ids, at)}&error=${encodeURIComponent(known ? error.message : 'Saving failed. Check the server log.')}`;
  }
  redirect(target);
}
