'use server';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { activeRun } from '../../../lib/pipeline/runs';
import { runCatalogueSync } from '../../../lib/taxonomy/catalogues';
import { escoClient } from '../../../lib/taxonomy/esco-client';
import { runEscoSync } from '../../../lib/taxonomy/esco-sync';

const shown = ['Catalogue errors', 'tech-skills.csv', 'role-family-members.csv', 'An ESCO sync', 'A catalogue sync'];

export async function syncReferenceData(form: FormData) {
  await requireEditor();
  const target = String(form.get('target') ?? '');
  let result = '';
  try {
    const db = await database();
    if (target === 'catalogues') {
      await runCatalogueSync(db);
      result = 'done=catalogues';
    } else if (target === 'esco') {
      if (await activeRun(db, 'sync', 'esco')) throw new Error('An ESCO sync is already running.');
      // Best effort: the sync runs in this server process after the response and stops if the server stops.
      // `npm run taxonomy -- sync esco` is the dependable path. Re-running is safe either way.
      after(async () => {
        try { await runEscoSync(db, escoClient()); } catch (error) { console.error('ESCO sync failed:', error); }
      });
      result = 'done=esco-started';
    } else throw new Error('Unknown sync target.');
  } catch (error) {
    const message = error instanceof Error && shown.some(prefix => error.message.startsWith(prefix)) ? error.message : 'The sync failed. Check the server log.';
    result = 'error=' + encodeURIComponent(message);
  }
  redirect('/quality?tab=quality&' + result);
}
