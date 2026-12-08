import { Pool } from 'pg';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

type Connection = {
  query<T extends object>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  transaction<T>(callback: (connection: Connection) => Promise<T>): Promise<T>;
  migrate(sql: string): Promise<void>;
  close(): Promise<void>;
};
let connection: Promise<Connection> | undefined;

export function databaseEnabled() {
  return process.env.RADAR_DEMO_ONLY !== '1' && Boolean(process.env.DATABASE_URL || process.env.LOCAL_DATABASE === '1');
}

async function connect(): Promise<Connection> {
  let db: Connection;
  if (process.env.DATABASE_URL) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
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
    const local = new PGlite(directory);
    db = {
      query: (sql, args) => local.query(sql, args),
      close: () => local.close(),
      migrate: async sql => { await local.exec(sql); },
      transaction: callback => local.transaction(tx => callback({ ...db, query: (sql, args) => tx.query(sql, args) })),
    };
  }
  await db.migrate(await readFile(resolve('db/001.sql'), 'utf8'));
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
