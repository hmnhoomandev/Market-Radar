// Fetching from TechMap for the data page (docs/quality-page-plan.md step 5). What the requests bought is never lost: the
// postings are written to vendor-data/techmap/ (which Git ignores) page by page, and then wait as an upload until the
// editor loads them.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Connection } from '../data/db';
import { fetchTechmap, TECHMAP_BEGINNER_LEVELS, TECHMAP_PAGE_SIZE, TECHMAP_SOURCE, type FetchLike } from '../sources/techmap/client';
import { storeUpload } from './uploads';

export type TechmapLevel = 'beginner' | 'all';
export const levelParam = (level: TechmapLevel) => (level === 'all' ? undefined : TECHMAP_BEGINNER_LEVELS);

/** Whether a fetched file holds only postings for beginners, by the name pullTechmap gives it. */
export const isBeginnerFile = (fileName: string) => fileName.includes('-beginner-since-');

export type PullOptions = {
  key: string; since: string; until: string; level: TechmapLevel; pages: number;
  directory?: string; fetchImpl?: FetchLike; pauseMs?: number; now?: Date;
  /** Called after each page with the number of pages received so far. */
  onProgress?: (pages: number) => void;
};

export async function pullTechmap(db: Connection, options: PullOptions) {
  const { key, since, until, level, pages, fetchImpl, pauseMs, now = new Date() } = options;
  const directory = options.directory ?? 'vendor-data/techmap';
  const name = `${now.toISOString().slice(0, 19).replaceAll(':', '-')}-${level}-since-${since}.json`;
  await mkdir(directory, { recursive: true });
  const result = await fetchTechmap(db, {
    key, since, until, level: levelParam(level), maxPages: pages, fetchImpl, pauseMs, now,
    onPage: async postings => {
      await writeFile(join(directory, name), JSON.stringify(postings), 'utf8');
      options.onProgress?.(Math.ceil(postings.length / TECHMAP_PAGE_SIZE));
    },
  });
  const uploadId = result.postings.length
    ? await storeUpload(db, { source: TECHMAP_SOURCE, name: 'TechMap', itOnly: false, fileName: name, content: JSON.stringify(result.postings), format: 'techmap' })
    : null;
  return { uploadId, received: result.postings.length, requests: result.requests, stopped: result.stopped, error: result.error };
}

/** The latest day already loaded from TechMap (YYYY-MM-DD), where a later fetch can start. */
export async function techmapLoadedThrough(db: Connection) {
  return (await db.query<{ day: string | null }>(
    "SELECT max(left(payload->>'dateCreated', 10)) AS day FROM radar_raw_records WHERE source = $1", [TECHMAP_SOURCE])).rows[0].day;
}

/** Fetched postings that wait for the editor to load them, newest first. */
export async function waitingFetches(db: Connection) {
  return (await db.query<{ id: string; file_name: string }>(
    "SELECT id, file_name FROM radar_uploads WHERE format = 'techmap' ORDER BY created_at DESC LIMIT 5")).rows;
}
