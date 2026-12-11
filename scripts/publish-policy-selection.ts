import { readFile, writeFile } from 'node:fs/promises';
import { closeDatabase, database } from '../lib/data/db';
import { defaultPolicy, monitorSettings } from '../lib/monitor-settings';
import { newsSelection, policyNews, type policySnapshot } from '../lib/policy/news';

async function main() {
  if (!process.env.DATABASE_URL) return;
  const path = 'lib/policy/snapshot.json';
  const archive = JSON.parse(await readFile(path, 'utf8')) as typeof policySnapshot;
  const rules = await monitorSettings(await database(), 'policy', defaultPolicy);
  const hidden: string[] = [];
  const priority: string[] = [];
  for (const item of policyNews(undefined, 365, archive, defaultPolicy)) {
    const selection = newsSelection(item, rules);
    if (!selection.visible) hidden.push(item.url);
    if (selection.priority) priority.push(item.url);
  }
  await writeFile(path, JSON.stringify({ ...archive, selection: { hidden, priority } }, null, 2) + '\n');
  console.log('Applied editorial selection to the public policy snapshot.');
}

main().catch(() => {
  console.error('Policy selection settings are unavailable.');
  process.exitCode = 1;
}).finally(() => closeDatabase());
