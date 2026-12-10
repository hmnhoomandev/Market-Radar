// Batch writes that work the same way with PGlite and pg: rows travel as one JSON parameter and are expanded
// with jsonb_to_recordset, so a batch is one statement whatever its size.

import type { Connection } from '../data/db';

export type Column = [name: string, sqlType: string];

const identifier = /^[a-z_][a-z0-9_]*$/;
function checkIdentifiers(names: string[]) {
  for (const name of names) if (!identifier.test(name)) throw new Error(`Unsafe SQL identifier: ${name}`);
}

/**
 * Inserts rows in batches. With `conflict`, existing rows are updated (the columns in `update`, default: all
 * non-key columns) or left alone when `update` is empty. With an update, rows must be unique on the conflict
 * key within one call: PostgreSQL refuses to update the same row twice in one statement.
 */
export async function bulkInsert(db: Connection, table: string, columns: Column[], rows: Record<string, unknown>[],
  options: { conflict?: string[]; update?: string[]; batchSize?: number } = {}) {
  const names = columns.map(([name]) => name);
  checkIdentifiers([table, ...names, ...(options.conflict ?? []), ...(options.update ?? [])]);
  const conflict = options.conflict;
  const update = options.update ?? names.filter(name => !conflict?.includes(name));
  const onConflict = !conflict ? ''
    : update.length ? ` ON CONFLICT (${conflict.join(',')}) DO UPDATE SET ${update.map(name => `${name}=excluded.${name}`).join(',')}`
      : ` ON CONFLICT (${conflict.join(',')}) DO NOTHING`;
  const definition = columns.map(([name, type]) => `${name} ${type}`).join(',');
  const sql = `INSERT INTO ${table}(${names.join(',')}) SELECT ${names.join(',')} FROM jsonb_to_recordset($1::jsonb) AS t(${definition})${onConflict}`;
  const size = options.batchSize ?? 1000;
  for (let start = 0; start < rows.length; start += size) {
    const batch = rows.slice(start, start + size).map(row => Object.fromEntries(names.map(name => [name, row[name] ?? null])));
    await db.query(sql, [JSON.stringify(batch)]);
  }
  return rows.length;
}
