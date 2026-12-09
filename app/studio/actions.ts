'use server';
import { saveRole } from '../../lib/roles';
import { applyBatch, createBatch } from '../../lib/batch';
import { redirect } from 'next/navigation';
import { requireEditor, signIn, signOut } from '../../lib/access';
import { changeRecord, createRun, enrichIntakeRow, extractRunWithAI, refreshSource, retryIntake, saveIntakeRow, saveIntakeText, saveMapping, saveSource, stageImport, transcribeIntake, transcribeIntakeWithProvider } from '../../lib/records';

export async function login(form: FormData) {
  const role = await signIn(String(form.get('email') ?? ''), String(form.get('password') ?? ''));
  redirect(role === 'editor' ? '/studio' : role === 'viewer' ? '/?dataset=real' : '/studio?error=sign-in');
}

export async function logout() {
  await signOut();
  redirect('/');
}

export async function updateStudio(form: FormData) {
  await requireEditor();
  const id = String(form.get('id') ?? '');
  const action = String(form.get('action') ?? '');
  let target = '/studio';
  try {
    if (action === 'source') await saveSource(form);
    else if (action === 'role-family') {
      await saveRole(form);
      target = '/studio#role-families';
    }
    else if (action === 'transcribe-intake' || action === 'transcribe-approved') {
      if (action === 'transcribe-approved') {
        if (form.get('approved') !== 'yes') throw new Error('Select the confirmation for sending this media file.');
        await transcribeIntakeWithProvider(id);
      } else await transcribeIntake(id);
      target = '/studio?run=' + encodeURIComponent(id);
    }
    else if (action === 'retry-intake') {
      await retryIntake(id);
      target = '/studio?run=' + encodeURIComponent(id);
    }
    else if (action === 'intake-text' || action === 'intake-row') {
      if (action === 'intake-text') await saveIntakeText(id,String(form.get('text') ?? ''));
      else await saveIntakeRow(id,String(form.get('reference') ?? ''),form);
      target = '/studio?run=' + encodeURIComponent(id);
    }
    else if (action === 'extract-ai' || action === 'enrich-row') {
      if (action === 'enrich-row') await enrichIntakeRow(id,String(form.get('reference') ?? ''));
      else await extractRunWithAI(id);
      target = '/studio?run=' + encodeURIComponent(id);
    } else if (action === 'batch-preview') target = '/studio?batch=' + await createBatch(form) + '#batch-edits';
    else if (action === 'batch-apply') {
      await applyBatch(id);
      target = '/studio?batch=' + encodeURIComponent(id) + '#batch-edits';
    } else if (action === 'refresh') target = '/studio?run=' + await refreshSource(id);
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
