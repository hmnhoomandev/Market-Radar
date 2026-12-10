// Saved reports (docs/insights-plan.md I10): a named address of the Overview or the Builder, so the team can
// come back to a question. Every signed-in staff member sees them all; the author or an editor renames or
// deletes one. This module manages team reports. Demo reports live in the visitor’s browser.

import type { StaffRole } from './auth/staff';
import type { Connection } from './data/db';

export type ReportPage = 'overview' | 'builder';
export type Report = { id: number; name: string; page: ReportPage; path: string; author_id: string; author: string; created_at: string; updated_at: string };
export type Actor = { id: string; role: StaffRole };

export const REPORTS_PATH = '/reports';
export const REPORT_NAME_MAX = 120;
const PAGES: Record<string, ReportPage> = { '/': 'overview', '/builder': 'builder' };

/** A message the page may show as it is. */
export class ReportError extends Error {}

/** The address to store: only the Overview or the Builder of this site, with its query; null for anything else. */
export function reportAddress(raw: string): { page: ReportPage; path: string } | null {
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  let parsed: URL;
  try { parsed = new URL(raw, 'http://radar.local'); } catch { return null; }
  const page = parsed.origin === 'http://radar.local' ? PAGES[parsed.pathname] : undefined;
  const path = parsed.pathname + parsed.search;
  return page && path.length <= 2000 ? { page, path } : null;
}

const cleanName = (name: string) => {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (!clean) throw new ReportError('Give the report a name.');
  if (clean.length > REPORT_NAME_MAX) throw new ReportError(`A name can have at most ${REPORT_NAME_MAX} characters.`);
  return clean;
};

export async function listReports(db: Connection): Promise<Report[]> {
  return (await db.query<Report>(`SELECT r.id, r.name, r.page, r.path, r.author_id,
      coalesce(s.email, CASE WHEN r.author_id = 'local' THEN 'Local editor' ELSE 'former staff member' END) AS author,
      r.created_at::text AS created_at, r.updated_at::text AS updated_at
    FROM radar_reports r LEFT JOIN radar_staff s ON s.id = r.author_id ORDER BY r.updated_at DESC, r.id DESC`)).rows;
}

export async function saveReport(db: Connection, author: string, name: string, address: string) {
  const target = reportAddress(address);
  if (!target) throw new ReportError('Only the Overview and the Builder can be saved.');
  const row = (await db.query<{ id: number }>('INSERT INTO radar_reports(name, page, path, author_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [cleanName(name), target.page, target.path, author])).rows[0];
  return row.id;
}

/** Whether the actor may change a report: its author, or any editor. */
export const mayChange = (actor: Actor, report: Pick<Report, 'author_id'>) => actor.role === 'editor' || actor.id === report.author_id;

export async function renameReport(db: Connection, actor: Actor, id: number, name: string) {
  const clean = cleanName(name);
  const changed = await db.query<{ id: number }>(`UPDATE radar_reports SET name = $2, updated_at = now()
    WHERE id = $1 AND ($3 = 'editor' OR author_id = $4) RETURNING id`, [id, clean, actor.role, actor.id]);
  if (!changed.rows.length) throw new ReportError('This report is not yours to rename, or it was deleted.');
}

export async function deleteReport(db: Connection, actor: Actor, id: number) {
  const deleted = await db.query<{ id: number }>(`DELETE FROM radar_reports WHERE id = $1 AND ($2 = 'editor' OR author_id = $3) RETURNING id`,
    [id, actor.role, actor.id]);
  if (!deleted.rows.length) throw new ReportError('This report is not yours to delete, or it was already deleted.');
}
