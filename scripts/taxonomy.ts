// Reference data commands (docs/mvp-plan.md step 3):
//   npm run taxonomy -- sync esco        pull occupations, ISCO groups and skills from the ESCO API (~30 min)
//   npm run taxonomy -- sync catalogues  load our own catalogues from config/*.csv
//   npm run taxonomy -- status           show the latest syncs and row counts
// Needs a database: DATABASE_URL, or LOCAL_DATABASE=1 for the embedded one (stop `next dev` first: the
// embedded database allows one process at a time).

import { closeDatabase, database } from '../lib/data/db';

const usage = 'Usage: npm run taxonomy -- sync esco | sync catalogues | status';

async function main() {
  const [command, target] = process.argv.slice(2);
  const db = await database();
  if (command === 'sync' && target === 'esco') {
    const { escoClient } = await import('../lib/taxonomy/esco-client');
    const { runEscoSync } = await import('../lib/taxonomy/esco-sync');
    const started = Date.now();
    const { report } = await runEscoSync(db, escoClient(), { log: message => console.log(message) });
    console.log(JSON.stringify({ ...report, failures: report.failures.length }, null, 2));
    for (const failure of report.failures) console.log(`failed: HTTP ${failure.status} ${failure.request}: ${failure.message}`);
    console.log(`ESCO sync finished in ${Math.round((Date.now() - started) / 1000)} s.`);
  } else if (command === 'sync' && target === 'catalogues') {
    const { runCatalogueSync } = await import('../lib/taxonomy/catalogues');
    const { report } = await runCatalogueSync(db);
    console.log(JSON.stringify(report, null, 2));
  } else if (command === 'status') {
    const { taxonomyStatus } = await import('../lib/taxonomy/status');
    console.log(JSON.stringify(await taxonomyStatus(db), null, 2));
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
}

// Close first, then set the failure code: PGlite writes process.exitCode itself while it runs and when it closes.
main()
  .finally(() => closeDatabase())
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
