'use server';
import { redirect } from 'next/navigation';
import { staffSession } from '../../lib/access';
import { digestChange } from '../../lib/digests';

export async function saveDigest(form: FormData) {
  const staff = await staffSession();
  if (!staff) throw new Error('Staff access is required.');
  let id: string;
  try { id = await digestChange(form,staff.id === 'local' ? null : staff.id); }
  catch { redirect('/digests?error=settings'); }
  redirect('/digests?id=' + encodeURIComponent(id));
}
