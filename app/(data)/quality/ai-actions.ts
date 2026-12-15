'use server';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { configuredModel, keyStatus, openRouterClient } from '../../../lib/ai/openrouter';
import { requireEditor } from '../../../lib/auth/session';
import { database, refreshStatistics } from '../../../lib/data/db';
import { aiState, refusal } from '../../../lib/pipeline/ai-run';
import { runEnrichment } from '../../../lib/pipeline/enrich';
import { runTask, startTask } from '../../../lib/pipeline/tasks';

export async function readWithAi(form: FormData) {
  await requireEditor();
  // The source just loaded travels along, so that its steps stay on screen.
  const source = String(form.get('source') ?? '');
  const page = /^[a-z0-9_-]{1,40}$/.test(source) ? `/quality?add=ai&source=${source}` : '/quality?add=ai';
  let target = page;
  try {
    if (!process.env.OPENROUTER_API_KEY) throw new Error('Add OPENROUTER_API_KEY to .env.local first.');
    const db = await database();
    const { estimate, running } = await aiState(db, configuredModel());
    if (running) throw new Error('The AI is already reading.');
    const { remaining } = await keyStatus();
    const reason = refusal(estimate, Number(form.get('texts')) || 0, remaining);
    if (reason) throw new Error(reason);
    const ai = openRouterClient();
    const task = await startTask(db, 'ai', { total: estimate.to_read, retry: page });
    // In this server process, after the response; it stops if the server stops. Stored answers are kept either way.
    after(() => runTask(db, task, async progress => {
      await runEnrichment(db, { ai, onProgress: progress });
      await refreshStatistics(db);
      return `${page}&done=read`;
    }, error => {
      console.error('AI run failed:', error instanceof Error ? error.message : error);
      return error instanceof Error ? error.message : 'The run stopped.';
    }));
    target = `/quality?task=${task.id}`;
  } catch (error) {
    target = `${page}&error=${encodeURIComponent(error instanceof Error ? error.message : 'The run did not start.')}`;
  }
  redirect(target);
}
