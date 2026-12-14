'use server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { levelParam, pullTechmap, type TechmapLevel } from '../../../lib/pipeline/techmap-pull';
import { countTechmap, requestsLeft, TECHMAP_MONTHLY_REQUESTS, TECHMAP_PAGE_SIZE, TECHMAP_SOURCE } from '../../../lib/sources/techmap/client';

const shown = ['TechMap', 'Invalid date', 'The quota', 'The month', 'The answer', 'A fetch'];
const message = (error: unknown) => {
  if (error instanceof Error && shown.some(prefix => error.message.startsWith(prefix))) return error.message;
  console.error('TechMap request failed:', error);
  return 'The request failed. Check the server log.';
};

// One fetch at a time: a second click must not spend the quota twice.
let fetching = false;

function choices(form: FormData) {
  const day = (name: string) => String(form.get(name) ?? '');
  const level: TechmapLevel = form.get('level') === 'all' ? 'all' : 'beginner';
  const since = day('since');
  const until = day('until');
  return { level, since, until, query: new URLSearchParams({ add: 'techmap', level, since, until }).toString() };
}

export async function countPostings(form: FormData) {
  await requireEditor();
  const { level, since, until, query } = choices(form);
  let target: string;
  try {
    const key = process.env.RAPIDAPI_KEY;
    if (!key) throw new Error('TechMap needs RAPIDAPI_KEY in .env.local.');
    if (since > until) throw new Error('Invalid date range: "from" is after "to".');
    const { total } = await countTechmap(await database(), { key, since, until, level: levelParam(level) });
    target = `/quality?${query}&total=${total}`;
  } catch (error) {
    target = `/quality?${query}&error=${encodeURIComponent(message(error))}`;
  }
  redirect(target);
}

export async function fetchPostings(form: FormData) {
  await requireEditor();
  const { level, since, until, query } = choices(form);
  let target: string;
  let mine = false;
  try {
    const key = process.env.RAPIDAPI_KEY;
    if (!key) throw new Error('TechMap needs RAPIDAPI_KEY in .env.local.');
    if (fetching) throw new Error('A fetch is already running. Wait for it to finish.');
    fetching = mine = true;
    const db = await database();
    const left = await requestsLeft(db, TECHMAP_SOURCE, TECHMAP_MONTHLY_REQUESTS);
    const wanted = Math.ceil((Number(form.get('total')) || 0) / TECHMAP_PAGE_SIZE);
    // "Try 30 postings first" sends a smaller number with its button.
    const pages = Math.min(wanted, left, Math.max(1, Number(form.get('pages')) || wanted));
    if (pages < 1) throw new Error('The quota leaves no request for a fetch.');
    const result = await pullTechmap(db, { key, since, until, level, pages });
    if (!result.uploadId) throw new Error(result.error ?? 'TechMap sent no postings for these filters.');
    target = `/quality?upload=${result.uploadId}&fetched=${result.received}&requests=${result.requests}${result.error ? `&error=${encodeURIComponent(result.error)}` : ''}`;
  } catch (error) {
    target = `/quality?${query}&error=${encodeURIComponent(message(error))}`;
  } finally {
    if (mine) fetching = false;
  }
  redirect(target);
}
