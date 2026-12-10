'use server';

// People & policy (docs/insights-plan.md I11): an editor saves a record for review, publishes it after checking its
// official reference, archives it, or adds Human's SEM starter drafts. Each action checks the session itself.

import { redirect } from 'next/navigation';
import { staffSession } from '../../../lib/auth/session';
import { database, databaseEnabled } from '../../../lib/data/db';
import {
  addStarters, archiveContext, CONTEXT_PATH, ContextError, publishContext, saveContext, type ContextCategory, type ContextRecord,
} from '../../../lib/context';

/** An error, with what was typed; `attempt` lets the form start again from these values after React resets it. */
export type RecordState = { error: string; category: ContextCategory; values: Partial<ContextRecord>; disclosure: boolean; attempt: number } | null;

const message = (error: unknown) => {
  if (error instanceof ContextError) return error.message;
  console.error('People & policy not changed:', error);
  return 'The change failed. Check the server log.';
};

const fields: (keyof ContextRecord)[] = ['title', 'geography', 'period', 'reference', 'explanation', 'population', 'unit', 'value'];

/** Saves a new record or a change for review; on an error the form keeps what was typed. */
export async function saveContextAction(_previous: RecordState, form: FormData): Promise<RecordState> {
  const session = await staffSession();
  if (!session || !databaseEnabled()) redirect('/signin');
  const category: ContextCategory = form.get('category') === 'statistic' ? 'statistic' : 'regulation';
  const values = Object.fromEntries(fields.map(key => [key, String(form.get(key) ?? '')])) as Partial<ContextRecord>;
  const disclosure = form.get('disclosure') === 'on';
  const id = String(form.get('id') ?? '') || undefined;
  try {
    await saveContext(await database(), session, { id, category, input: values, disclosure });
  } catch (error) {
    return { error: message(error), category, values, disclosure, attempt: Date.now() };
  }
  redirect(`${CONTEXT_PATH}?done=saved#review`);
}

async function change(run: (actor: { id: string; role: 'viewer' | 'editor' }) => Promise<string>) {
  const session = await staffSession();
  let target: string;
  if (!session || !databaseEnabled()) target = '/signin';
  else {
    try {
      target = `${CONTEXT_PATH}?done=${await run(session)}`;
    } catch (error) {
      target = `${CONTEXT_PATH}?error=${encodeURIComponent(message(error))}#review`;
    }
  }
  redirect(target);
}

export async function publishContextAction(form: FormData) {
  await change(async actor => {
    await publishContext(await database(), actor, String(form.get('id') ?? ''), form.get('checked') === 'on');
    return 'published';
  });
}

export async function archiveContextAction(form: FormData) {
  await change(async actor => {
    await archiveContext(await database(), actor, String(form.get('id') ?? ''));
    return 'archived#review';
  });
}

export async function addStartersAction() {
  await change(async actor => `starters-${await addStarters(await database(), actor)}#review`);
}
