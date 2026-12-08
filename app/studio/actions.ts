'use server';
import { redirect } from 'next/navigation';
import { requireEditor, signIn } from '../../lib/access';
import { changeRecord, createRun, refreshSource, saveMapping, saveSource, stageImport } from '../../lib/records';

export async function login(form: FormData) {
  redirect(await signIn(String(form.get('password') ?? '')) ? '/studio' : '/studio?error=sign-in');
}

export async function updateStudio(form: FormData) {
  await requireEditor();
  const id = String(form.get('id') ?? '');
  const action = String(form.get('action') ?? '');
  let target = '/studio';
  try {
    if (action === 'source') await saveSource(form);
    else if (action === 'refresh') target = '/studio?run=' + await refreshSource(id);
    else if (action === 'upload') {
      const entry = form.get('file');
      const pasted = String(form.get('paste') ?? '').trim();
      const file = entry instanceof File && entry.size ? entry : pasted ? new File([pasted], 'pasted.txt') : null;
      if (!file) throw new Error('Select a file or enter structured text.');
      target = '/studio?run=' + await createRun(String(form.get('source') ?? ''), file);
    } else if (action === 'mapping') {
      await saveMapping(id, form);
      target = '/studio?run=' + encodeURIComponent(id);
    } else if (action === 'stage') {
      await stageImport(id);
      target = '/studio?run=' + encodeURIComponent(id);
    } else {
      await changeRecord(form.get('dataset') === 'real' ? 'real' : 'demo', id, action, form);
    }
  } catch (error) {
    const message = error instanceof Error && !('code' in error) && ['Enter ', 'Choose ', 'Select ', 'Provide ', 'Files ', 'An imported ', 'A mapping ', 'The source ', 'Title ', 'Publishing ', 'Import ', 'Duplicate column'].some(prefix => error.message.startsWith(prefix)) ? error.message : 'The operation failed. Review the input and retry.';
    redirect('/studio?error=' + encodeURIComponent(message));
  }
  redirect(target);
}
