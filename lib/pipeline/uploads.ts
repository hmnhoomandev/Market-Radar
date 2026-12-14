// Files sent from the sources page that wait for the editor's confirmation (db/010_uploads.sql).

import type { Connection } from '../data/db';
import type { CsvMapping } from '../sources/csv/adapter';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const SOURCE_NAME = /^[a-z][a-z0-9_-]{1,31}$/;

export type Upload = {
  id: string; source: string; name: string; it_only: boolean; file_name: string; content: string; delimiter: string | null; mapping: CsvMapping | null;
  /** `table` for the CSV connector, `x28` for the postings of an x28 export, `techmap` for fetched postings. */
  format: 'table' | 'x28' | 'techmap';
};

export async function storeUpload(db: Connection, upload: { source: string; name: string; itOnly: boolean; fileName: string; content: string; mapping?: CsvMapping | null; delimiter?: string | null; format?: Upload['format'] }) {
  // Fetched postings cost requests, so they wait until they are loaded or discarded.
  await db.query("DELETE FROM radar_uploads WHERE created_at < now() - interval '1 day' AND format <> 'techmap'");
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO radar_uploads(source, name, it_only, file_name, content, mapping, delimiter, format) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) RETURNING id',
    [upload.source, upload.name, upload.itOnly, upload.fileName, upload.content, JSON.stringify(upload.mapping ?? {}), upload.delimiter ?? null, upload.format ?? 'table']);
  return rows[0].id;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function readUpload(db: Connection, id: string) {
  if (!uuid.test(id)) return null;
  const { rows } = await db.query<Upload>('SELECT id, source, name, it_only, file_name, content, delimiter, mapping, format FROM radar_uploads WHERE id = $1', [id]);
  return rows[0] ?? null;
}

/** The matching the editor chose, kept so that a reload shows it; an empty mapping means "match by name". */
export async function saveMapping(db: Connection, id: string, mapping: CsvMapping, delimiter: string | null) {
  await db.query('UPDATE radar_uploads SET mapping = $2::jsonb, delimiter = $3 WHERE id = $1', [id, JSON.stringify(mapping), delimiter]);
}

export async function deleteUpload(db: Connection, id: string) {
  if (uuid.test(id)) await db.query('DELETE FROM radar_uploads WHERE id = $1', [id]);
}
