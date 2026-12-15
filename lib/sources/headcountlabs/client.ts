// Asking Headcount Labs without ever going over the free plan (docs/headcountlabs-plan.md §3.2): 100,000 job records a
// UTC month, 1,000 requests a day, one a second. Records and requests are counted before a request is sent, so a crash
// never lets the count fall behind the service's; the answer then corrects them, and the service's own numbers (its
// X-Data-* headers) raise them. The changes feed is not used: it cannot be narrowed to a country or a title. The key is
// passed in by the caller and is never written to a message, a log or a file here.

import type { Connection } from '../../data/db';
import { HEADCOUNT_SOURCE, headcountRecords } from './adapter';

export const HEADCOUNT_API = 'https://api.headcountlabs.com/v1';
export const HEADCOUNT_MONTHLY_RECORDS = 100_000;
export const HEADCOUNT_DAILY_REQUESTS = 1000;
export const HEADCOUNT_PAGE_SIZE = 250;
export const HEADCOUNT_PAUSE_MS = 1100;
/** A longer wait than this is not waited out: the run stops and can be continued later. */
const LONGEST_WAIT_MS = 90_000;
const ATTEMPTS = 3;

/**
 * Title words that ask for IT postings, in groups because a search holds at most 400 characters. Wide on purpose: the
 * gate and the AI decide. A job can match several groups; it is stored once.
 */
export const HEADCOUNT_TITLE_GROUPS = [
  'developer OR entwickler OR softwareentwickler OR programmer OR développeur OR software OR frontend OR backend OR fullstack OR devops',
  '"data engineer" OR "data analyst" OR "data scientist" OR "machine learning" OR "business intelligence" OR "ai engineer" OR database',
  '"it support" OR helpdesk OR sysadmin OR "system administrator" OR systemadministrator OR systemtechniker OR "ict" OR informaticien OR informatiker OR mediamatiker',
  '"network engineer" OR "security engineer" OR cybersecurity OR "cyber security" OR "cloud engineer" OR "system engineer" OR "platform engineer"',
  '"business analyst" OR "product owner" OR "scrum master" OR "qa engineer" OR "test engineer" OR "it consultant" OR "ux designer" OR "it project" OR sap',
  'applikationsentwickler OR webentwickler OR programmierer OR programmeur OR informatik OR informatique OR wirtschaftsinformatik OR "web developer" OR "ui designer"',
  // Beginners (the service has no level filter): phrases that pair a beginner word with an IT word, so that internships
  // and apprenticeships of other trades are not downloaded.
  '"junior developer" OR "junior software" OR "junior engineer" OR "junior data" OR "junior it" OR "junior consultant" OR "junior analyst" OR "junior devops" OR "junior frontend" OR "junior backend" OR "junior cloud" OR "junior security" OR "junior qa" OR "junior test" OR "junior sap" OR "junior business analyst" OR "junior project" OR "junior product" OR "junior system" OR "junior network"',
  '"trainee software" OR "trainee developer" OR "trainee it" OR "internship software" OR "software intern" OR "praktikum informatik" OR "praktikum software" OR "lehrstelle informatik" OR "lehrstelle applikationsentwickler" OR "lehrstelle mediamatiker" OR "stage informatique" OR "apprenti informaticien" OR "werkstudent informatik" OR "graduate software" OR "berufseinsteiger informatik"',
  // More IT words, by skill, architecture, infrastructure and the other languages of Switzerland.
  'java OR python OR javascript OR typescript OR react OR angular OR kubernetes OR golang OR embedded OR firmware OR devsecops OR sre OR "site reliability" OR "software architect" OR "solution architect" OR "enterprise architect" OR "it architect" OR "data architect" OR "technical lead" OR "tech lead" OR "engineering manager" OR "tech support"',
  'salesforce OR servicenow OR abap OR "sap consultant" OR "sap developer" OR "erp consultant" OR "dynamics 365" OR "power bi" OR tableau OR snowflake OR databricks OR etl OR dba OR "database administrator" OR "ml engineer" OR mlops OR llm OR "prompt engineer" OR "research engineer" OR "applied scientist" OR "bi developer"',
  '"penetration tester" OR "security analyst" OR "information security" OR ciso OR "it security" OR "network administrator" OR "infrastructure engineer" OR "it operations" OR "it manager" OR "it project manager" OR "it projektleiter" OR "application support" OR "technical support" OR "support engineer" OR "service desk" OR "it administrator" OR "software tester"',
  '"ingénieur logiciel" OR "ingénieur informatique" OR "chef de projet informatique" OR "administrateur système" OR "analyste programmeur" OR "ingegnere software" OR sviluppatore OR informatico OR softwareingenieur OR informatikerin OR "it-spezialist" OR systemspezialist OR "it-projektleiter" OR applikationsverantwortlicher OR testmanager OR "it-berater" OR "it consultant" OR "technischer berater"',
] as const;

export type FetchLike = (url: string, init: { headers: Record<string, string> }) => Promise<{
  ok: boolean; status: number; json(): Promise<unknown>; headers?: { get(name: string): string | null };
}>;

const month = (now: Date) => now.toISOString().slice(0, 7);
const day = (now: Date) => now.toISOString().slice(0, 10);

/** What has been used this month and today, as far as we know. */
export async function headcountUsage(db: Connection, now: Date = new Date()) {
  const rows = (await db.query<{ period: string; records: number; requests: number }>(
    'SELECT period, records, requests FROM radar_record_usage WHERE source = $1 AND period IN ($2, $3)', [HEADCOUNT_SOURCE, month(now), day(now)])).rows;
  const records = rows.find(row => row.period === month(now))?.records ?? 0;
  const requestsToday = rows.find(row => row.period === day(now))?.requests ?? 0;
  return { records, recordsLeft: Math.max(0, HEADCOUNT_MONTHLY_RECORDS - records), requestsToday, requestsLeft: Math.max(0, HEADCOUNT_DAILY_REQUESTS - requestsToday) };
}

const add = (db: Connection, period: string, records: number, requests: number) => db.query(
  `INSERT INTO radar_record_usage(source, period, records, requests) VALUES ($1, $2, greatest($3::int, 0), $4)
   ON CONFLICT (source, period) DO UPDATE SET records = greatest(radar_record_usage.records + $3::int, 0), requests = radar_record_usage.requests + $4::int`,
  [HEADCOUNT_SOURCE, period, records, requests]);

/** Books one request and the most records it can bring; null when the month or the day has no room left. */
async function reserve(db: Connection, pageSize: number, now: Date) {
  return db.transaction(async tx => {
    const usage = await headcountUsage(tx, now);
    const limit = Math.min(pageSize, usage.recordsLeft);
    if (limit < 1 || usage.requestsLeft < 1) return null;
    await add(tx, month(now), limit, 1);
    await add(tx, day(now), 0, 1);
    return limit;
  });
}

/** Corrects the booking by what the answer says: the records it charged, and the service's own counts. */
async function settle(db: Connection, reserved: number, charged: number, headers: { get(name: string): string | null } | undefined, now: Date) {
  await add(db, month(now), charged - reserved, 0);
  const number = (name: string) => { const value = Number(headers?.get(name) ?? NaN); return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null; };
  const usage = await headcountUsage(db, now);
  const records = headers?.get('x-data-records-window') === 'day' ? null : number('x-data-records-used');
  if (records !== null && records > usage.records) await add(db, month(now), records - usage.records, 0);
  const requests = number('x-data-requests-used');
  if (requests !== null && requests > usage.requestsToday) await add(db, day(now), 0, requests - usage.requestsToday);
}

export type HeadcountRequest = {
  key: string;
  titles: string;
  currentness: string;
  /** ISO timestamp: only records changed since then. */
  updatedSince?: string | null;
  cursor?: string | null;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

export type HeadcountPage =
  | { ok: true; records: unknown[]; next: string | null; watermark: string | null }
  /** `quota`: the month or the day is used up; `cursor`: the cursor is no longer good; `error`: anything else. */
  | { ok: false; reason: 'quota' | 'cursor' | 'error'; message: string };

const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/** One page of Swiss jobs. Waits out short rate limits and passing server errors; never sends a request over the plan. */
export async function headcountPage(db: Connection, request: HeadcountRequest): Promise<HeadcountPage> {
  if (!request.key) throw new Error('No Headcount Labs key.');
  const send: FetchLike = request.fetchImpl ?? ((url, init) => fetch(url, init));
  const sleep = request.sleep ?? wait;
  const clock = request.now ?? (() => new Date());
  let failure = 'Headcount Labs could not be reached.';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const now = clock();
    const limit = await reserve(db, HEADCOUNT_PAGE_SIZE, now);
    if (limit === null) return { ok: false, reason: 'quota', message: 'The free records of this month or the requests of today are used up. Continue later.' };
    const params = new URLSearchParams({ country: 'CH', title_advanced: request.titles, currentness: request.currentness, limit: String(limit) });
    if (request.updatedSince) params.set('updated_since', request.updatedSince);
    if (request.cursor) params.set('cursor', request.cursor);
    let answer: Awaited<ReturnType<FetchLike>>;
    try { answer = await send(`${HEADCOUNT_API}/jobs?${params}`, { headers: { Authorization: `Bearer ${request.key}`, Accept: 'application/json' } }); }
    catch { await sleep(HEADCOUNT_PAUSE_MS * attempt); continue; } // the booking stays: the answer may have been counted
    const body = await answer.json().catch(() => null) as { next_cursor?: unknown; snapshot_watermark?: unknown; error?: { code?: unknown; retryable?: unknown } } | null;
    let records: unknown[] = [];
    let unreadable = false;
    if (answer.ok) { try { records = headcountRecords(body); } catch { unreadable = true; } }
    const charged = Number(answer.headers?.get('x-data-records-charged') ?? NaN);
    await settle(db, limit, Number.isFinite(charged) ? charged : records.length, answer.headers, now);
    if (answer.ok) {
      if (unreadable) return { ok: false, reason: 'error', message: 'The answer of Headcount Labs could not be read.' };
      const next = typeof body?.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null;
      return { ok: true, records, next, watermark: typeof body?.snapshot_watermark === 'string' ? body.snapshot_watermark : null };
    }
    const code = typeof body?.error?.code === 'string' ? body.error.code : '';
    failure = `Headcount Labs answered HTTP ${answer.status}${/^[a-z_]{1,40}$/.test(code) ? ` (${code})` : ''}.`;
    if (answer.status === 401 || answer.status === 403) return { ok: false, reason: 'error', message: `Headcount Labs refused the key (HTTP ${answer.status}). Check HEADCOUNT_LABSAPI_KEY.` };
    if (answer.status === 400 && request.cursor) return { ok: false, reason: 'cursor', message: failure };
    if (answer.status === 429) {
      const after = Number(answer.headers?.get('retry-after') ?? NaN) * 1000;
      const pause = Number.isFinite(after) && after >= 0 ? after : 5000;
      if (code === 'data_limit_exceeded' || pause > LONGEST_WAIT_MS) return { ok: false, reason: 'quota', message: 'Headcount Labs says the limit of the plan is used up (HTTP 429). Continue later.' };
      await sleep(pause);
      continue;
    }
    if (answer.status >= 500 && body?.error?.retryable !== false) { await sleep(3000 * attempt); continue; }
    return { ok: false, reason: 'error', message: failure };
  }
  return { ok: false, reason: 'error', message: failure };
}
