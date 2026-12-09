'use server';

import { redirect } from 'next/navigation';
import { staffSession } from '../../lib/access';
import { deleteReport, reportParameters, saveReport } from '../../lib/reports';
import { url } from '../../lib/analytics';

export async function updateReport(form: FormData) {
  const staff = await staffSession();
  if (!staff) throw new Error('Staff sign-in required.');
  if (form.get('action') === 'delete') {
    await deleteReport(staff.id,String(form.get('id') ?? ''));
    redirect('/analysis');
  }
  const title = String(form.get('title') ?? '').trim().slice(0,80);
  const raw = String(form.get('parameters') ?? '');
  if (!title || raw.length > 10_000) redirect('/analysis');
  const values = new URLSearchParams(raw);
  const query = reportParameters(Object.fromEntries(values));
  if (query.data === 'review' && staff.role !== 'editor') delete query.data;
  await saveReport(staff.id,title,query);
  redirect(url('/analysis',query) + '#saved-analyses');
}
