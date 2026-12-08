'use server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../lib/access';
import { addOfficialDrafts, editorialChange } from '../../lib/editorial';

export async function changeEditorial(form: FormData) {
  await requireEditor();
  try {
    if (form.get('action') === 'starters') await addOfficialDrafts();
    else await editorialChange(form);
  }
  catch { redirect('/policy?error=validation'); }
  redirect('/policy');
}
