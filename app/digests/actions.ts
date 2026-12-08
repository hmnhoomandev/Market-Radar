'use server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../lib/access';
import { digestChange } from '../../lib/digests';

export async function saveDigest(form: FormData) {
  await requireEditor();
  let id: string;
  try { id = await digestChange(form); }
  catch { redirect('/digests?error=settings'); }
  redirect('/digests?id=' + encodeURIComponent(id));
}
