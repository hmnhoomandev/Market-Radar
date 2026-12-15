// Downloading from Headcount Labs into radar_source_inbox (docs/headcountlabs-plan.md §3.2). The first run fetches every
// Swiss IT posting that is open; later runs fetch what changed since the last finished one, closed postings included.
// The place in the run is saved with each page, so a stopped run continues where it was, and a second run stores
// nothing twice. Every answer is kept whole; nothing reaches the job tables here.

import type { Connection } from '../data/db';
import { bulkInsert } from './sql';
import { canonicalJson, sha256 } from './load';
import { normalize } from '../taxonomy/normalize';
import type { PlaceLookup } from '../sources/csv/adapter';
import { readPlaceLookup } from '../sources/csv/lookup';
import { adaptHeadcount, HEADCOUNT_SOURCE, headcountFacts } from '../sources/headcountlabs/adapter';
import { HEADCOUNT_PAUSE_MS, HEADCOUNT_TITLE_GROUPS, headcountPage, type FetchLike } from '../sources/headcountlabs/client';
import { seedMarks } from './marks';

/** Changes are asked for from this long before the last run's snapshot; storing a record again changes nothing. */
const OVERLAP_MS = 24 * 60 * 60 * 1000;
/** A group whose cursor stops working this often in one run ends the run. */
const MOST_RESTARTS = 3;

export type SyncState = {
  kind: 'all' | 'changes';
  since: string | null;
  group: number;
  cursor: string | null;
  /** The snapshot time of the run's first answer: where the next run's changes start. */
  mark: string | null;
  restarts: number;
};

export async function syncStatus(db: Connection) {
  const row = (await db.query<{ state: SyncState | null; watermark: Date | null }>(
    'SELECT state, watermark FROM radar_source_sync WHERE source = $1', [HEADCOUNT_SOURCE])).rows[0];
  return { state: row?.state ?? null, watermark: row?.watermark ? new Date(row.watermark).toISOString() : null };
}

/** Stores records in the inbox, one row per posting id. Returns how many are new and how many cannot be used. */
export async function storeRecords(db: Connection, records: unknown[], lookup: PlaceLookup, now: Date = new Date()) {
  const rows = new Map<string, Record<string, unknown>>();
  let unusable = 0;
  for (const record of records) {
    const facts = headcountFacts(record, now);
    if (!facts) { unusable++; continue; }
    const job = adaptHeadcount([record], { lookup, now }).jobs[0]?.job;
    if (!job) unusable++;
    rows.set(facts.externalId, {
      source: HEADCOUNT_SOURCE, external_id: facts.externalId, payload: record, job_hash: job ? sha256(canonicalJson(job)) : null,
      company_name: facts.companyName, company_norm: facts.companyName ? normalize(facts.companyName) : null,
      remote: facts.remote, countries: facts.countries, open: facts.open, source_updated_at: facts.updatedAt, fetched_at: now.toISOString(),
    });
  }
  if (!rows.size) return { received: records.length, added: 0, unusable };
  const known = (await db.query<{ external_id: string }>(
    'SELECT external_id FROM radar_source_inbox WHERE source = $1 AND external_id = ANY($2::text[])', [HEADCOUNT_SOURCE, [...rows.keys()]])).rows.length;
  await bulkInsert(db, 'radar_source_inbox', [['source', 'text'], ['external_id', 'text'], ['payload', 'jsonb'], ['job_hash', 'text'], ['company_name', 'text'],
    ['company_norm', 'text'], ['remote', 'boolean'], ['countries', 'smallint'], ['open', 'boolean'], ['source_updated_at', 'timestamptz'], ['fetched_at', 'timestamptz']],
  [...rows.values()], { conflict: ['source', 'external_id'], batchSize: 100 });
  return { received: records.length, added: rows.size - known, unusable };
}

export type DownloadOptions = {
  key: string;
  /** At most this many requests in this call; none means until the end. */
  maxPages?: number;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  pauseMs?: number;
  now?: () => Date;
  configDirectory?: string;
  /** Called after each page with the groups of title words finished, and all of them. */
  onProgress?: (done: number, total: number) => void;
};

export type Download = {
  received: number; added: number; unusable: number; requests: number;
  /** end: everything is downloaded; pages: the page limit; quota and error: stopped, to be continued. */
  stopped: 'end' | 'pages' | 'quota' | 'error';
  error: string | null;
};

const save = (db: Connection, state: SyncState | null, watermark: string | null) => db.query(
  `INSERT INTO radar_source_sync(source, state, watermark) VALUES ($1, $2::jsonb, $3)
   ON CONFLICT (source) DO UPDATE SET state = excluded.state, watermark = coalesce(excluded.watermark, radar_source_sync.watermark), updated_at = now()`,
  [HEADCOUNT_SOURCE, state ? JSON.stringify(state) : null, watermark]);

export async function downloadHeadcount(db: Connection, options: DownloadOptions): Promise<Download> {
  if (!options.key) throw new Error('No Headcount Labs key.');
  const clock = options.now ?? (() => new Date());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)));
  const lookup = await readPlaceLookup(db, options.configDirectory);
  const groups = HEADCOUNT_TITLE_GROUPS;
  const stored = await syncStatus(db);
  let state: SyncState = stored.state ?? {
    kind: stored.watermark ? 'changes' : 'all', group: 0, cursor: null, mark: null, restarts: 0,
    since: stored.watermark ? new Date(Date.parse(stored.watermark) - OVERLAP_MS).toISOString() : null,
  };
  const total: Download = { received: 0, added: 0, unusable: 0, requests: 0, stopped: 'pages', error: null };
  while (total.requests < (options.maxPages ?? Infinity)) {
    if (total.requests > 0) await sleep(options.pauseMs ?? HEADCOUNT_PAUSE_MS);
    const page = await headcountPage(db, {
      key: options.key, titles: groups[state.group], cursor: state.cursor, updatedSince: state.since,
      currentness: state.kind === 'all' ? 'current,uncertain' : 'current,uncertain,not_current',
      fetchImpl: options.fetchImpl, sleep: options.sleep, now: options.now,
    });
    total.requests++;
    if (!page.ok) {
      if (page.reason === 'cursor' && state.restarts < MOST_RESTARTS) {
        state = { ...state, cursor: null, restarts: state.restarts + 1 };
        await save(db, state, null);
        continue;
      }
      total.stopped = page.reason === 'quota' ? 'quota' : 'error';
      total.error = page.message;
      break;
    }
    const mark = state.mark ?? page.watermark ?? clock().toISOString();
    const group = page.next ? state.group : state.group + 1;
    const finished = group >= groups.length;
    state = { ...state, mark, group, cursor: page.next };
    // The postings and the place in the run are saved together: a crash cannot separate them.
    await db.transaction(async tx => {
      const added = await storeRecords(tx, page.records, lookup, clock());
      total.received += added.received;
      total.added += added.added;
      total.unusable += added.unusable;
      await save(tx, finished ? null : state, finished ? mark : null);
    });
    options.onProgress?.(Math.min(group, groups.length), groups.length);
    if (finished) { total.stopped = 'end'; break; }
  }
  await seedMarks(db);
  return total;
}
