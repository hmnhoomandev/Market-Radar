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
let connection: Promise<Connection> | undefined;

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

async function connect(): Promise<Connection> {
  const connectionString = process.env.DATABASE_URL;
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
    const directory = resolve(process.env.LOCAL_DATABASE_DIR || '.market-radar/postgres');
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
  } catch (error) {
    // Release the pool or the local database files, so that a retry can connect again.
    await db.close().catch(() => undefined);
    throw error;
  }
  return db;
}

export function database() {
  if (!databaseEnabled()) throw new Error('Database access is unconfigured.');
  connection ??= connect().catch(error => { connection = undefined; throw error; });
  return connection;
}

export async function closeDatabase() {
  const db = await connection;
  connection = undefined;
  await db?.close();
}
