'use server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../lib/access';
import { editorialChange } from '../../lib/editorial';

export async function changeEditorial(form: FormData) {
  await requireEditor();
  try { await editorialChange(form); }
  catch { redirect('/policy?error=validation'); }
  redirect('/policy');
}
