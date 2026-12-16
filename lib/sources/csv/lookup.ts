// The place lookup of the CSV connector from what the database and config/places.csv know.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Connection } from '../../data/db';
import { parseCsv } from '../../taxonomy/csv';
import { placeLookup } from './adapter';

export async function readPlaceLookup(db: Connection, configDirectory = resolve('config')) {
  const cantons = (await db.query<{ code: string; label: string; labels: Record<string, string> | null }>(
    'SELECT code, label, labels FROM radar_cantons')).rows
    .map(row => ({ code: row.code, labels: [row.label, ...Object.values(row.labels ?? {})].filter((label): label is string => typeof label === 'string' && Boolean(label)) }));
  const places = parseCsv(await readFile(join(configDirectory, 'places.csv'), 'utf8')).map(row => ({ place: row.place, canton: row.canton }));
  return placeLookup(cantons, places);
}
