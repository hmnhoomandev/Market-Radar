// Rebuilds the demo database (lib/sources/demo): our catalogues and invented postings, never x28 data.
// Usage: npm run demo [-- --as-of YYYY-MM-DD] [--jobs N] [--seed N]
// Uses DEMO_DATABASE_URL, or the embedded database in LOCAL_DEMO_DATABASE_DIR (default .market-radar/postgres-demo).
// The embedded database serves one process at a time: stop `npm run dev` first.

import { closeDatabase, demoDatabase } from '../lib/data/db';
import { buildDemo } from '../lib/sources/demo';

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};
const number = (name: string) => {
  const value = option(name);
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new Error(`--${name} needs a whole number`);
  return Number(value);
};
async function main() {
  const asOf = option('as-of');
  if (asOf && !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error('--as-of needs YYYY-MM-DD');
  try {
    const started = Date.now();
    const report = await buildDemo(await demoDatabase(), { asOf, jobs: number('jobs'), seed: number('seed') });
    console.log(`Demo database rebuilt in ${((Date.now() - started) / 1000).toFixed(1)} s: ${report.jobs} postings, ${report.companies} employers, `
      + `${report.occupations} occupations, ${report.skills} skill mentions (+${report.inferred} inferred), as of ${report.asOf}.`);
  } finally {
    await closeDatabase();
  }
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
