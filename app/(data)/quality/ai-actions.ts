'use server';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { configuredModel, keyStatus, openRouterClient } from '../../../lib/ai/openrouter';
import { requireEditor } from '../../../lib/auth/session';
import { database, refreshStatistics } from '../../../lib/data/db';
import { aiState, refusal } from '../../../lib/pipeline/ai-run';
import { runEnrichment } from '../../../lib/pipeline/enrich';

// Between the click and the run's own record there is a moment a second click could slip into.
let starting = false;

export async function readWithAi(form: FormData) {
  await requireEditor();
  let target = '/quality?add=ai';
  try {
    if (!process.env.OPENROUTER_API_KEY) throw new Error('Add OPENROUTER_API_KEY to .env.local first.');
    const db = await database();
    const { estimate, running } = await aiState(db, configuredModel());
    if (running || starting) throw new Error('The AI is already reading.');
    const { remaining } = await keyStatus();
    const reason = refusal(estimate, Number(form.get('texts')) || 0, remaining);
    if (reason) throw new Error(reason);
    const ai = openRouterClient();
    starting = true;
    // In this server process, after the response; it stops if the server stops. Stored answers are kept either way.
    after(async () => {
      try {
        await runEnrichment(db, { ai });
        await refreshStatistics(db);
      } catch (error) {
        console.error('AI run failed:', error instanceof Error ? error.message : error);
      } finally { starting = false; }
    });
  } catch (error) {
    target = `/quality?add=ai&error=${encodeURIComponent(error instanceof Error ? error.message : 'The run did not start.')}`;
  }
  redirect(target);
}
