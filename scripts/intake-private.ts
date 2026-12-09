import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { closeDatabase, database } from '../lib/db';
import { createRun, importPreview, saveSource, stageImport, type Source } from '../lib/records';

async function main() {
  const [label, filename] = process.argv.slice(2);
  if (!label || !filename) throw new Error('Supply a source label and local file path.');
  const db = await database();
  let source = (await db.query<Source>("SELECT * FROM radar_sources WHERE label=$1 AND dataset='real' AND rights='private' ORDER BY id LIMIT 1", [label])).rows[0];
  if (!source) {
    const settings = new FormData();
    settings.set('label', label);
    settings.set('dataset', 'real');
    settings.set('rights', 'private');
    settings.set('mode', 'upload');
    settings.set('enabled', 'on');
    await saveSource(settings);
    source = (await db.query<Source>("SELECT * FROM radar_sources WHERE label=$1 AND dataset='real' AND rights='private' ORDER BY id LIMIT 1", [label])).rows[0];
  }
  const run = await createRun(source.id,new File([await readFile(filename)],basename(filename)));
  const preview = await importPreview(run);
  if (!preview) throw new Error('Import was not retained.');
  const valid = preview.rows.filter(row => row.posting).length;
  const duplicates = preview.rows.filter(row => row.state === 'Duplicate in upload').length;
  if (valid && process.argv.includes('--stage')) await stageImport(run);
  console.log(JSON.stringify({ valid, rejected: preview.rows.length - valid, duplicates, state: valid && process.argv.includes('--stage') ? 'staged privately' : preview.run.status }));
}

main().catch(() => { console.error('Private intake failed. Check source settings and database configuration.'); process.exitCode = 1; }).finally(closeDatabase);
