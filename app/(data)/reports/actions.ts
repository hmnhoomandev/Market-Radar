'use server';

// Saved reports (docs/insights-plan.md I10): save from the Overview or the Builder, rename and delete on /reports.
// Each action checks the session itself: a guest cannot save, and only the author or an editor can change one.

import { redirect } from 'next/navigation';
import { staffSession } from '../../../lib/auth/session';
import { database, databaseEnabled } from '../../../lib/data/db';
import { deleteReport, renameReport, ReportError, REPORTS_PATH, saveReport } from '../../../lib/reports';

export type SaveState = { saved: true; name: string } | { error: string } | null;

const message = (error: unknown) => {
  if (error instanceof ReportError) return error.message;
  console.error('Report not saved:', error);
  return 'Saving failed. Check the server log.';
};

/** Saves the address the form names; the result is shown next to the Save button. */
export async function saveReportAction(_previous: SaveState, form: FormData): Promise<SaveState> {
  const session = await staffSession();
  if (!session || !databaseEnabled()) return { error: 'Sign in to save reports for the team.' };
  const name = String(form.get('name') ?? '');
  try {
    await saveReport(await database(), session.id, name, String(form.get('path') ?? ''));
    return { saved: true, name: name.trim() };
  } catch (error) {
    return { error: message(error) };
  }
}

const reportId = (form: FormData) => {
  const id = Number(form.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

async function change(form: FormData, run: (id: number, actor: { id: string; role: 'viewer' | 'editor' }) => Promise<void>, done: string) {
  const session = await staffSession();
  const id = reportId(form);
  let target = `${REPORTS_PATH}?done=${done}`;
  if (!session || !databaseEnabled()) target = '/signin';
  else if (!id) target = `${REPORTS_PATH}?error=${encodeURIComponent('Unknown report.')}`;
  else {
    try {
      await run(id, session);
    } catch (error) {
      target = `${REPORTS_PATH}?error=${encodeURIComponent(message(error))}`;
    }
  }
  redirect(target);
}

export async function renameReportAction(form: FormData) {
  await change(form, async (id, actor) => renameReport(await database(), actor, id, String(form.get('name') ?? '')), 'renamed');
}

export async function deleteReportAction(form: FormData) {
  await change(form, async (id, actor) => deleteReport(await database(), actor, id), 'deleted');
}
