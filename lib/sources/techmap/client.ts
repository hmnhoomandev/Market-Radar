// Asking TechMap's job postings API through RapidAPI, with a monthly request counter (docs/data-pipeline-plan.md §10).
// The free plan holds 1,000 postings a month, 10 to a request, so 100 requests; a request over the plan is billed. The
// counter lives in the database (radar_api_usage) and a request is counted before it is sent, so a crash, a timeout or
// an error answer never lets the count fall behind what RapidAPI bills. The key is read by the caller and is never
// written to a message, a log or a file here.

import type { Connection } from '../../data/db';
import { techmapPostings } from './adapter';

export const TECHMAP_SOURCE = 'techmap';
export const TECHMAP_HOST = 'daily-international-job-postings.p.rapidapi.com';
/** Requests a month on the free plan; the caller can lower or raise it for another plan. */
export const TECHMAP_MONTHLY_REQUESTS = 100;
/** Postings in one answer, per the provider's helper. A shorter answer is the last page. */
export const TECHMAP_PAGE_SIZE = 10;

export type FetchLike = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** The calendar month (UTC) a request belongs to, as `YYYY-MM`. */
export const usageMonth = (now: Date = new Date()) => now.toISOString().slice(0, 7);

export async function requestsUsed(db: Connection, source: string, month = usageMonth()) {
  return (await db.query<{ requests: number }>('SELECT requests FROM radar_api_usage WHERE source = $1 AND month = $2', [source, month])).rows[0]?.requests ?? 0;
}

/** Counts one request when the month still has room for it: the number of requests used with this one, or null when the quota is spent. */
export async function reserveRequest(db: Connection, source: string, quota: number, month = usageMonth()) {
  if (quota <= 0) return null;
  const { rows } = await db.query<{ requests: number }>(
    `INSERT INTO radar_api_usage(source, month, requests) VALUES ($1, $2, 1)
     ON CONFLICT (source, month) DO UPDATE SET requests = radar_api_usage.requests + 1, updated_at = now()
     WHERE radar_api_usage.requests < $3
     RETURNING requests`, [source, month, quota]);
  return rows[0]?.requests ?? null;
}

export type TechmapQuery = {
  /** The key from RapidAPI. */
  key: string;
  /** YYYY-MM-DD: postings created from this day on. */
  since: string;
  country?: string;
  /** A rough filter on the title, to save the quota; it decides nothing. */
  title?: string;
  /** Most pages (requests) this call may spend. */
  maxPages: number;
  quota?: number;
  fetchImpl?: FetchLike;
  now?: Date;
};

export type TechmapFetch = {
  postings: unknown[];
  requests: number;
  /** Why it stopped: the last page came (end), the page limit of this call, the month's quota, or an error answer (the pages before it are kept). */
  stopped: 'end' | 'pages' | 'quota' | 'error';
  error: string | null;
  used: number;
  quota: number;
};

function failure(status: number) {
  if (status === 401 || status === 403) return 'TechMap refused the key (HTTP ' + status + '): check the key and that the plan is subscribed.';
  if (status === 429) return 'TechMap says the rate or the monthly quota is used up (HTTP 429).';
  return `TechMap answered HTTP ${status}.`;
}

/** Pages through the answers for one day range until the last page, the page limit or the quota; the first request over the quota is never sent. */
export async function fetchTechmap(db: Connection, query: TechmapQuery): Promise<TechmapFetch> {
  if (!query.key) throw new Error('No RapidAPI key.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(query.since) || Number.isNaN(Date.parse(query.since))) throw new Error(`Invalid date "${query.since}"; use YYYY-MM-DD.`);
  if (!Number.isInteger(query.maxPages) || query.maxPages < 1) throw new Error('--pages needs a whole number of at least 1.');
  const quota = query.quota ?? TECHMAP_MONTHLY_REQUESTS;
  const month = usageMonth(query.now);
  const send: FetchLike = query.fetchImpl ?? ((url, init) => fetch(url, init));
  const postings: unknown[] = [];
  let requests = 0;
  let stopped: TechmapFetch['stopped'] = 'pages';
  let error: string | null = null;
  for (let page = 1; page <= query.maxPages; page++) {
    const used = await reserveRequest(db, TECHMAP_SOURCE, quota, month);
    if (used === null) { stopped = 'quota'; break; }
    requests++;
    const params = new URLSearchParams({ countryCode: query.country ?? 'ch', dateCreated: query.since, page: String(page) });
    if (query.title) params.set('title', query.title);
    let answer: Awaited<ReturnType<FetchLike>>;
    try { answer = await send(`https://${TECHMAP_HOST}/api/v2/jobs/search?${params}`, { headers: { 'X-RapidAPI-Host': TECHMAP_HOST, 'X-RapidAPI-Key': query.key } }); }
    catch { error = 'TechMap could not be reached.'; stopped = 'error'; break; }
    if (!answer.ok) { error = failure(answer.status); stopped = 'error'; break; }
    let list: unknown[];
    try { list = techmapPostings(await answer.json()); }
    catch (problem) { error = problem instanceof Error ? problem.message : 'The answer could not be read.'; stopped = 'error'; break; }
    postings.push(...list);
    if (list.length < TECHMAP_PAGE_SIZE) { stopped = 'end'; break; }
  }
  return { postings, requests, stopped, error, used: await requestsUsed(db, TECHMAP_SOURCE, month), quota };
}
