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
/** Postings in one answer. A shorter answer is the last page. */
export const TECHMAP_PAGE_SIZE = 10;
/** The free plan allows one request a second. */
export const TECHMAP_PAUSE_MS = 1100;
/** Title words that ask for IT postings: comma is "or", quotes keep a phrase. Rough on purpose; the gate and the AI decide. */
export const TECHMAP_IT_TITLES = 'developer,entwickler,software,devops,informatik,développeur,"data engineer","data analyst",sysadmin';
/** The provider's level words that mean a beginner (its `careerLevel` filter; not in its parameter list, but it works). */
export const TECHMAP_BEGINNER_LEVELS = 'Junior,Intern,Student,Apprentice';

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
  /** YYYY-MM-DD: postings created from this day on, up to `until` (by default today). */
  since: string;
  until?: string;
  /** The provider's level words, comma separated; none asks for every level. */
  level?: string;
  pauseMs?: number;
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

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** The filters a search and a count share. The API reads `dateCreated` as one day, so a range needs both bounds. */
function filters(query: Pick<TechmapQuery, 'since' | 'until' | 'country' | 'title' | 'level' | 'now'>) {
  const until = query.until ?? (query.now ?? new Date()).toISOString().slice(0, 10);
  for (const day of [query.since, until]) if (!isDay(day)) throw new Error(`Invalid date "${day}"; use YYYY-MM-DD.`);
  const params = new URLSearchParams({ countryCode: query.country ?? 'ch', dateCreatedMin: query.since, dateCreatedMax: until, isDuplicate: 'false' });
  params.set('title', query.title ?? TECHMAP_IT_TITLES);
  if (query.level) params.set('careerLevel', query.level);
  return params;
}

const headers = (key: string) => ({ 'X-RapidAPI-Host': TECHMAP_HOST, 'X-RapidAPI-Key': key });

/** How many postings the filters match, for one request: what to look at before spending the quota on pages. */
export async function countTechmap(db: Connection, query: Omit<TechmapQuery, 'maxPages'>) {
  if (!query.key) throw new Error('No RapidAPI key.');
  const params = filters(query);
  const quota = query.quota ?? TECHMAP_MONTHLY_REQUESTS;
  const month = usageMonth(query.now);
  const used = await reserveRequest(db, TECHMAP_SOURCE, quota, month);
  if (used === null) throw new Error(`The month's quota of ${quota} requests is used up.`);
  const send: FetchLike = query.fetchImpl ?? ((url, init) => fetch(url, init));
  let answer: Awaited<ReturnType<FetchLike>>;
  try { answer = await send(`https://${TECHMAP_HOST}/api/v2/jobs/count?${params}`, { headers: headers(query.key) }); }
  catch { throw new Error('TechMap could not be reached.'); }
  if (!answer.ok) throw new Error(failure(answer.status));
  const total = Number((await answer.json() as { totalCount?: unknown } | null)?.totalCount);
  if (!Number.isFinite(total)) throw new Error('The answer holds no count.');
  return { total, used, quota };
}

/** Pages through the answers for one day range until the last page, the page limit or the quota; the first request over the quota is never sent. */
export async function fetchTechmap(db: Connection, query: TechmapQuery): Promise<TechmapFetch> {
  if (!query.key) throw new Error('No RapidAPI key.');
  const shared = filters(query);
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
    const params = new URLSearchParams(shared);
    params.set('page', String(page));
    if (page > 1) await new Promise(done => setTimeout(done, query.pauseMs ?? TECHMAP_PAUSE_MS));
    let answer: Awaited<ReturnType<FetchLike>>;
    try { answer = await send(`https://${TECHMAP_HOST}/api/v2/jobs/search?${params}`, { headers: headers(query.key) }); }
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
