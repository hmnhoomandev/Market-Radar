'use server';

import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/access';
import { changeRecord } from '../../../lib/records';

export async function updateCleanRecord(form: FormData) {
  await requireEditor();
  const id = String(form.get('id') ?? '');
  const action = String(form.get('action') ?? '');
  const page = Math.max(1,Number.parseInt(String(form.get('page') ?? ''),10) || 1);
  const target = '/studio/clean?page=' + page;
  if (!/^[a-f0-9]{64}$/.test(id) || !['edit','publish','archive','restore'].includes(action)) redirect(target);
  try {
    await changeRecord('real',id,action,form);
  } catch {
    redirect(target + '&error=' + (action === 'publish' ? 'rights' : 'validation'));
  }
  redirect(target + '&updated=yes');
}
