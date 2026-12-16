import { writeFile } from 'node:fs/promises';
import { database, closeDatabase } from '../lib/data/db';
import { exportSnapshot } from '../lib/data/public-copy';

async function main() {
  const bytes = await exportSnapshot(await database());
  await writeFile('config/headcount-public.json.gz', bytes);
}

main().finally(() => closeDatabase()).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
