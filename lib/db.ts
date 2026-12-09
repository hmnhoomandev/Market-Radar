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
let cleanConnection: Promise<Connection> | undefined;

export function databaseEnabled() {
  return process.env.RADAR_DEMO_ONLY !== '1' && Boolean(process.env.DATABASE_URL || process.env.LOCAL_DATABASE === '1');
}

async function connect(clean = false): Promise<Connection> {
  const connectionString = clean ? process.env.CLEAN_DATABASE_URL : process.env.DATABASE_URL;
  let db: Connection;
  if (connectionString) {
    const pool = new Pool({ connectionString, max: 5 });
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
    if (clean && process.env.DATABASE_URL) throw new Error('The source staging workflow requires CLEAN_DATABASE_URL for a second private database.');
    const intakeDirectory = resolve(process.env.LOCAL_DATABASE_DIR || '.market-radar/postgres');
    const directory = clean ? resolve(process.env.LOCAL_CLEAN_DATABASE_DIR || intakeDirectory + '-clean') : intakeDirectory;
    if (clean && directory === intakeDirectory) throw new Error('The source staging workflow requires a separate clean database directory.');
    await mkdir(directory, { recursive: true });
    const local = new PGlite(directory);
    db = {
      query: (sql, args) => local.query(sql, args),
      close: () => local.close(),
      migrate: async sql => { await local.exec(sql); },
      transaction: callback => local.transaction(tx => callback({ ...db, query: (sql, args) => tx.query(sql, args) })),
    };
  }
  await db.migrate(await readFile(resolve(clean ? 'db/002-clean.sql' : 'db/001.sql'), 'utf8'));
  return db;
}

export function database() {
  if (!databaseEnabled()) throw new Error('Database access is unconfigured.');
  connection ??= connect().catch(error => { connection = undefined; throw error; });
  return connection;
}

export function cleanDatabase() {
  if (!databaseEnabled()) throw new Error('Database access is unconfigured.');
  if (process.env.CLEAN_DATABASE_URL && process.env.CLEAN_DATABASE_URL === process.env.DATABASE_URL) throw new Error('The source staging workflow requires a separate database.');
  cleanConnection ??= connect(true).catch(error => { cleanConnection = undefined; throw error; });
  return cleanConnection;
}

export async function closeDatabase() {
  const [db, clean] = await Promise.all([connection,cleanConnection]);
  connection = undefined;
  cleanConnection = undefined;
  await Promise.all([db?.close(),clean?.close()]);
}
