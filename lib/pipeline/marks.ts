// Employers left out of the statistics: resellers that republish remote jobs, suspicious employers and names that are
// no employer (docs/headcountlabs-plan.md §3.3). Their postings are marked, never deleted, and a mark can be turned
// off. The names are not in Git: the first ones come from a file in vendor-data/, later ones from the page.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Connection } from '../data/db';
import { exclusionReasons, type ExclusionReason } from '../domain/vocabulary';
import { parseCsv } from '../taxonomy/csv';
import { normalize } from '../taxonomy/normalize';

export const MARKS_FILE = 'vendor-data/headcountlabs/excluded-employers.csv';

/** Brings every job in line with the marks. Call after a load or a change of a mark. */
export async function applyMarks(db: Connection) {
  const marks = new Map((await db.query<{ name_norm: string; reason: ExclusionReason }>(
    'SELECT name_norm, reason FROM radar_employer_marks WHERE active')).rows.map(row => [row.name_norm, row.reason]));
  const companies = (await db.query<{ id: string; name: string }>('SELECT id, name FROM radar_companies')).rows
    .flatMap(company => { const reason = marks.get(normalize(company.name)); return reason ? [{ id: company.id, reason }] : []; });
  const { rows } = await db.query<{ id: string }>(
    `UPDATE radar_jobs j SET excluded_reason = m.reason
     FROM (SELECT k.id AS job_id, t.reason FROM radar_jobs k
             LEFT JOIN jsonb_to_recordset($1::jsonb) AS t(id text, reason text) ON t.id = k.company_id) m
     WHERE m.job_id = j.id AND j.excluded_reason IS DISTINCT FROM m.reason RETURNING j.id`, [JSON.stringify(companies)]);
  return rows.length;
}

/** Turns a mark on or off and applies it to the stored jobs. */
export async function setMark(db: Connection, name: string, reason: ExclusionReason, active: boolean) {
  const norm = normalize(name);
  if (!norm) throw new Error('Give the employer a name.');
  if (!exclusionReasons.includes(reason)) throw new Error('Choose a reason.');
  return db.transaction(async tx => {
    await tx.query(
      `INSERT INTO radar_employer_marks(name_norm, name, reason, active) VALUES ($1, $2, $3, $4)
       ON CONFLICT (name_norm) DO UPDATE SET reason = excluded.reason, active = excluded.active, updated_at = now()`,
      [norm, name.trim().slice(0, 200), reason, active]);
    return applyMarks(tx);
  });
}

/** The first marks, from the file when there is one: only names that have no mark yet, on or off. */
export async function seedMarks(db: Connection, path = resolve(process.env.RADAR_MARKS_FILE || join(...MARKS_FILE.split('/')))) {
  let content: string;
  try { content = await readFile(path, 'utf8'); }
  catch { return 0; }
  let added = 0;
  for (const row of parseCsv(content)) {
    const norm = normalize(row.name ?? '');
    const reason = exclusionReasons.find(item => item === row.reason) ?? 'other';
    if (!norm) continue;
    added += (await db.query('INSERT INTO radar_employer_marks(name_norm, name, reason) VALUES ($1, $2, $3) ON CONFLICT (name_norm) DO NOTHING RETURNING 1', [norm, row.name.trim(), reason])).rows.length;
  }
  if (added) await applyMarks(db);
  return added;
}

export type Mark = { name: string; reason: ExclusionReason; jobs: number; waiting: number };

/** The marks that are on, with what each holds back: stored jobs and downloaded postings. */
export async function listMarks(db: Connection): Promise<Mark[]> {
  const marks = (await db.query<{ name_norm: string; name: string; reason: ExclusionReason; waiting: number }>(
    `SELECT m.name_norm, m.name, m.reason, (SELECT count(*)::int FROM radar_source_inbox i WHERE i.company_norm = m.name_norm) AS waiting
     FROM radar_employer_marks m WHERE m.active ORDER BY m.name_norm`)).rows;
  const jobs = new Map<string, number>();
  for (const row of (await db.query<{ name: string; n: number }>(
    `SELECT c.name, count(*)::int AS n FROM radar_jobs j JOIN radar_companies c ON c.id = j.company_id WHERE j.excluded_reason IS NOT NULL GROUP BY c.name`)).rows) {
    jobs.set(normalize(row.name), (jobs.get(normalize(row.name)) ?? 0) + row.n);
  }
  return marks.map(mark => ({ name: mark.name, reason: mark.reason, jobs: jobs.get(mark.name_norm) ?? 0, waiting: mark.waiting }));
}

/** Downloaded employers that look like a reseller: several postings, mostly remote and naming three countries or more. */
export async function markCandidates(db: Connection, limit = 8) {
  return (await db.query<{ name: string; postings: number; remote: number }>(
    `SELECT min(company_name) AS name, count(*)::int AS postings, count(*) FILTER (WHERE remote AND countries >= 3)::int AS remote
     FROM radar_source_inbox i WHERE company_norm IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM radar_employer_marks m WHERE m.name_norm = i.company_norm)
     GROUP BY company_norm HAVING count(*) >= 3 AND count(*) FILTER (WHERE remote AND countries >= 3) * 5 >= count(*) * 3
     ORDER BY count(*) DESC, 1 LIMIT $1`, [limit])).rows;
}
