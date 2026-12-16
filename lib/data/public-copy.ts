// What guests see (docs/architecture.md, R3): a copy of the Headcount Labs jobs, the one source whose licence
// (ODbL) lets us show it, in the second database. The copy holds no posting text, title, link or quote, and nothing
// of the other sources, so no page, filter list or AI answer for a guest can give them away.

import { readFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { HEADCOUNT_SOURCE } from '../sources/headcountlabs/adapter';
import { refreshStatistics, type Connection } from './db';

type Row = Record<string, unknown>;

/** The run that stands for the copy: it gives the pages their source and as-of date, and keeps the copy's hash. */
export const PUBLIC_RUN = 'public-copy';
/** How long a copy is served before the real database is read again for changes. */
const CHECK_EVERY_MS = 60_000;

/** Our own catalogues (config/ and ESCO), copied whole, in an order their references allow. */
const CATALOGUES = [
  'radar_taxonomy_versions', 'radar_isco_groups', 'radar_occupations', 'radar_skills', 'radar_skill_implications',
  'radar_role_family_catalog', 'radar_role_family_members', 'radar_aliases', 'radar_languages', 'radar_cefr_levels',
  'radar_education_levels', 'radar_regions', 'radar_cantons', 'radar_industries',
];

const SHOWN = `SELECT u.id FROM radar_universe u WHERE u.source = '${HEADCOUNT_SOURCE}'`;

async function rows(db: Connection, sql: string) {
  return (await db.query<{ row: Row }>(`SELECT to_jsonb(t) AS row FROM (${sql}) t`)).rows.map(item => item.row);
}

async function insert(db: Connection, table: string, values: Row[]) {
  for (let start = 0; start < values.length; start += 1000) {
    await db.query(`INSERT INTO ${table} OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,
      [JSON.stringify(values.slice(start, start + 1000))]);
  }
}

/** The jobs guests may see, with everything that could quote a posting left out. */
async function read(real: Connection) {
  const jobs = (await rows(real, `SELECT * FROM radar_jobs WHERE id IN (${SHOWN}) ORDER BY id`)).map(job => ({
    ...job, source: job.source, title: 'IT job', url: null, text_clean: null, text_hash: null, duplicate_of: null, run_id: PUBLIC_RUN,
  }));
  const companies = (await rows(real, `SELECT * FROM radar_companies WHERE id IN
    (SELECT company_id FROM radar_jobs WHERE id IN (${SHOWN})) ORDER BY id`)).map(company => ({ ...company, uid: null }));
  const locations = await rows(real, `SELECT * FROM radar_job_locations WHERE job_id IN (${SHOWN}) ORDER BY job_id, canton`);
  const skills = (await rows(real, `SELECT * FROM radar_job_skills WHERE job_id IN (${SHOWN}) ORDER BY job_id, skill_id, origin`))
    .map(skill => ({ ...skill, evidence: null, source_tag: null }));
  const languages = (await rows(real, `SELECT * FROM radar_job_languages WHERE job_id IN (${SHOWN}) ORDER BY job_id, language, origin`))
    .map(language => ({ ...language, evidence: null }));
  const asOf = (await real.query<{ as_of: string | null }>(
    `SELECT max(as_of)::text AS as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND status = 'ok' AND source = $1`, [HEADCOUNT_SOURCE])).rows[0].as_of;
  return { asOf, companies, jobs, locations, skills, languages };
}

const storedHash = async (guest: Connection) => (await guest.query<{ hash: string }>(
  "SELECT stats->>'hash' AS hash FROM radar_pipeline_runs WHERE id = $1", [PUBLIC_RUN])).rows[0]?.hash ?? null;

/** Brings the copy up to date; false when there is nothing to copy. Exported for the tests. */
export async function copyPublic(real: Connection, guest: Connection) {
  const data = await read(real);
  const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
  const stored = await storedHash(guest);
  if (stored === hash) return true;
  if (!data.jobs.length && !stored) return false;
  return replaceCopy(guest, data, await readCatalogues(real), hash);
}

async function readCatalogues(real: Connection) {
  const catalogues: Record<string, Row[]> = {};
  for (const table of CATALOGUES) catalogues[table] = await rows(real, `SELECT * FROM ${table}`);
  return catalogues;
}

type Snapshot = { data: Awaited<ReturnType<typeof read>>; catalogues: Record<string, Row[]> };

/** Export only the same redacted rows guests see, never a database dump. */
export async function exportSnapshot(real: Connection) {
  const data = await read(real);
  if (!data.jobs.length || !data.asOf) throw new Error('No public Headcount Labs jobs to export.');
  return gzipSync(JSON.stringify({ data, catalogues: await readCatalogues(real) }));
}

export async function restoreSnapshot(guest: Connection, bytes: Buffer) {
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (await storedHash(guest) === hash) return;
  const { data, catalogues }: Snapshot = JSON.parse(gunzipSync(bytes).toString());
  if (!data.jobs.length || !data.asOf || data.jobs.some(job => job.source !== HEADCOUNT_SOURCE ||
    job.url || job.text_clean || job.text_hash || job.title !== 'IT job') ||
    data.skills.some(skill => skill.evidence || skill.source_tag) || data.languages.some(language => language.evidence)) {
    throw new Error('Invalid public snapshot.');
  }
  await replaceCopy(guest, data, catalogues, hash);
}

const loaded = new WeakMap<Connection, Promise<void>>();
export function loadSnapshot(guest: Connection) {
  let task = loaded.get(guest);
  if (!task) {
    task = readFile('config/headcount-public.json.gz')
      .then(bytes => restoreSnapshot(guest, bytes))
      .catch(error => { loaded.delete(guest); throw error; });
    loaded.set(guest, task);
  }
  return task;
}

async function replaceCopy(guest: Connection, data: Snapshot['data'], catalogues: Snapshot['catalogues'], hash: string) {
  await guest.transaction(async tx => {
    await tx.query(`TRUNCATE ${[...CATALOGUES, 'radar_companies', 'radar_jobs', 'radar_pipeline_runs'].join(', ')} CASCADE`);
    for (const table of CATALOGUES) await insert(tx, table, catalogues[table]);
    await tx.query(`INSERT INTO radar_pipeline_runs(id, kind, source, input, status, as_of, finished_at, stats)
      VALUES ($1, 'ingest', $2, 'copy for guests', 'ok', $3, now(), $4)`, [PUBLIC_RUN, HEADCOUNT_SOURCE, data.asOf, JSON.stringify({ hash })]);
    await insert(tx, 'radar_companies', data.companies);
    await insert(tx, 'radar_jobs', data.jobs);
    await insert(tx, 'radar_job_locations', data.locations);
    await insert(tx, 'radar_job_skills', data.skills);
    await insert(tx, 'radar_job_languages', data.languages);
  });
  await refreshStatistics(guest);
  return data.jobs.length > 0;
}

let checked = 0;
let running: Promise<boolean> | undefined;

/**
 * Whether guests have the public copy, made or refreshed on the way. The first copy is waited for; later ones are
 * made beside the request, which reads the copy that is there.
 */
export async function publicCopy(real: () => Promise<Connection>, guest: Connection) {
  const has = await storedHash(guest) !== null;
  if (has && Date.now() - checked < CHECK_EVERY_MS) return true;
  running ??= (async () => {
    try {
      const copied = await copyPublic(await real(), guest);
      checked = Date.now();
      return copied;
    } finally { running = undefined; }
  })();
  if (!has) return running;
  running.catch(error => console.error('The copy for guests was not refreshed:', error));
  return true;
}
