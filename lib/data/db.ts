import { Pool, types } from 'pg';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// SQL date columns are read as 'YYYY-MM-DD' text by both drivers. By default pg returns a Date at local
// midnight and PGlite a Date at UTC midnight, so the same row would show different days.
const DATE_OID = 1082;
const keepDateText = (value: string) => value;
const pgTypes = {
  getTypeParser: ((id: number, format?: 'text' | 'binary') =>
    id === DATE_OID ? keepDateText : types.getTypeParser(id, format)) as typeof types.getTypeParser,
};

export type Connection = {
  query<T extends object>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  transaction<T>(callback: (connection: Connection) => Promise<T>): Promise<T>;
  migrate(sql: string): Promise<void>;
  close(): Promise<void>;
};

/**
 * Two databases with the same schema (docs/restructure-plan.md R3): `real` holds the x28 data for signed-in
 * staff, `demo` the invented postings for guests. Each is shared PostgreSQL when its URL is set, otherwise an
 * embedded PGlite directory under .market-radar/.
 */
export type DatabaseKind = 'real' | 'demo';
const targets: Record<DatabaseKind, () => { url: string | undefined; directory: string }> = {
  real: () => ({ url: process.env.DATABASE_URL, directory: process.env.LOCAL_DATABASE_DIR || '.market-radar/postgres' }),
  demo: () => ({ url: process.env.DEMO_DATABASE_URL, directory: process.env.LOCAL_DEMO_DATABASE_DIR || '.market-radar/postgres-demo' }),
};
const connections: Partial<Record<DatabaseKind, Promise<Connection>>> = {};

const migrationName = /^(\d{3})(?:_[a-z0-9_-]+)?\.sql$/;

// Every db/NNN.sql or db/NNN_name.sql file, in number order. Each file must be idempotent: all of them are
// applied on every start.
export async function migrationFiles(directory = resolve('db')) {
  const files = (await readdir(directory)).filter(name => migrationName.test(name)).sort();
  const numbers = files.map(name => migrationName.exec(name)![1]);
  const repeated = numbers.find((number, index) => numbers.indexOf(number) !== index);
  if (repeated) throw new Error(`Two migrations share the number ${repeated} in ${directory}.`);
  return files.map(name => resolve(directory, name));
}

export function databaseEnabled() {
  return process.env.RADAR_DEMO_ONLY !== '1' && Boolean(process.env.DATABASE_URL || process.env.LOCAL_DATABASE === '1');
}

async function connect(kind: DatabaseKind): Promise<Connection> {
  const { url: connectionString, directory: localDirectory } = targets[kind]();
  let db: Connection;
  if (connectionString) {
    const pool = new Pool({ connectionString, max: 5, types: pgTypes });
    db = {
      query: (sql, args) => pool.query(sql, args),
      close: () => pool.end(),
      migrate: async sql => { await db.transaction(async tx => {
        await tx.query('SELECT pg_advisory_xact_lock(603)');
        await tx.query(sql);
      }); },
      async transaction(callback) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const value = await callback({ ...db, query: (sql, args) => client.query(sql, args) });
          await client.query('COMMIT');
          return value;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally { client.release(); }
      },
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const directory = resolve(localDirectory);
    await mkdir(directory, { recursive: true });
    const local = new PGlite(directory, { parsers: { [DATE_OID]: keepDateText } });
    db = {
      query: (sql, args) => local.query(sql, args),
      close: () => local.close(),
      migrate: async sql => { await local.exec(sql); },
      transaction: callback => local.transaction(tx => callback({ ...db, query: (sql, args) => tx.query(sql, args) })),
    };
  }
  try {
    for (const file of await migrationFiles()) await db.migrate(await readFile(file, 'utf8'));
    // PGlite runs no autovacuum, so a database filled before refreshStatistics existed has no planner statistics.
    if (!connectionString && await unanalyzed(db)) await refreshStatistics(db);
  } catch (error) {
    // Release the pool or the local database files, so that a retry can connect again.
    await db.close().catch(() => undefined);
    throw error;
  }
  return db;
}

/**
 * Updates the planner statistics after a bulk write (an ingest, the demo build). Without them PostgreSQL guesses the
 * size of every table and picks slow plans: on the 900 demo postings the Overview took 3–5 s instead of under 1 s.
 * Shared PostgreSQL also does this by itself (autovacuum), the embedded PGlite never does.
 */
export async function refreshStatistics(db: Connection) {
  await db.query('ANALYZE');
}

/** Jobs stored but never analysed. */
async function unanalyzed(db: Connection) {
  const { rows } = await db.query<{ missing: boolean }>(`SELECT EXISTS (SELECT 1 FROM radar_jobs)
    AND NOT EXISTS (SELECT 1 FROM pg_stats WHERE schemaname = 'public' AND tablename = 'radar_jobs') AS missing`);
  return rows[0].missing;
}

function open(kind: DatabaseKind) {
  connections[kind] ??= connect(kind).catch(error => { connections[kind] = undefined; throw error; });
  return connections[kind];
}

/** The real database (x28 data). Only signed-in staff requests and the pipeline commands open it. */
export function database() {
  if (!databaseEnabled()) throw new Error('Database access is unconfigured.');
  return open('real');
}

/** The demo database (invented postings, lib/sources/demo). Guests see only this one. */
export function demoDatabase() {
  return open('demo');
}

export async function closeDatabase(kind?: DatabaseKind) {
  for (const key of kind ? [kind] : (Object.keys(targets) as DatabaseKind[])) {
    const db = await connections[key]?.catch(() => undefined);
    connections[key] = undefined;
    await db?.close();
  }
}
