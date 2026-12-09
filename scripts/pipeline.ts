// Pipeline commands (docs/mvp-plan.md step 4 onwards):
//   npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD]   load an x28 export into the raw layer and the star
//   npm run pipeline -- status                                   show what the x28 layer holds now
// Needs a database: DATABASE_URL, or LOCAL_DATABASE=1 for the embedded one (stop `next dev` first: the
// embedded database allows one process at a time). Load the reference data first (npm run taxonomy).
// x28 files stay in vendor-data/x28/, which Git ignores (plan D12).

import { closeDatabase, database } from '../lib/db';

const usage = 'Usage: npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD] | status';

async function main() {
  const args = process.argv.slice(2);
  const option = (name: string) => {
    const index = args.indexOf(name);
    if (index < 0) return undefined;
    const [, value] = args.splice(index, 2);
    if (!value) throw new Error(`${name} needs a value.`);
    return value;
  };
  const asOf = option('--as-of');
  const [command, source, file] = args;
  if (command === 'ingest' && source === 'x28' && file) {
    const { readX28File } = await import('../lib/pipeline/x28/adapter');
    const { ingestX28 } = await import('../lib/pipeline/load');
    const records = await readX28File(file);
    const db = await database();
    const started = Date.now();
    const { report, warnings } = await ingestX28(db, records, { input: file, asOf });
    console.log(JSON.stringify(report, null, 2));
    for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
    if (warnings.length > 30) console.log(`… and ${warnings.length - 30} more warnings (see /quality).`);
    console.log(`x28 ingest finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } else if (command === 'status' && !source) {
    const { jobSummary } = await import('../lib/pipeline/status');
    console.log(JSON.stringify(await jobSummary(await database()), null, 2));
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
}

main()
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => closeDatabase());
