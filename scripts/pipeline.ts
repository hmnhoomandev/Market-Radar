// Pipeline commands (docs/mvp-plan.md step 4 onwards):
//   npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD]   load an x28 export into the raw layer and the star
//   npm run pipeline -- status                                   show what the x28 layer holds now
//   npm run pipeline -- map x28 [--no-ai] [--refresh] [--model M] map x28 tags to concepts (step 5), then re-project
//   npm run pipeline -- coverage                                 show how far the tag map covers the loaded tags
//   npm run pipeline -- review x28 <file> [--min-jobs N]         write the current map as a CSV worksheet for review;
//                                                                reviewed rows go to config/x28-tag-map.csv
// The AI step needs OPENROUTER_API_KEY in .env.local; OPENROUTER_MODEL overrides the default model.
// Needs a database: DATABASE_URL, or LOCAL_DATABASE=1 for the embedded one (stop `next dev` first: the
// embedded database allows one process at a time). Load the reference data first (npm run taxonomy).
// x28 files stay in vendor-data/x28/, which Git ignores (plan D12).

import { closeDatabase, database } from '../lib/db';

const usage = 'Usage: npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD] | status | map x28 [--no-ai] [--refresh] [--model M]'
  + ' | coverage | review x28 <file> [--min-jobs N]';

async function main() {
  const args = process.argv.slice(2);
  const option = (name: string) => {
    const index = args.indexOf(name);
    if (index < 0) return undefined;
    const [, value] = args.splice(index, 2);
    if (!value) throw new Error(`${name} needs a value.`);
    return value;
  };
  const flag = (name: string) => {
    const index = args.indexOf(name);
    if (index >= 0) args.splice(index, 1);
    return index >= 0;
  };
  const asOf = option('--as-of');
  const model = option('--model');
  const minJobs = Number(option('--min-jobs') ?? 1);
  const noAi = flag('--no-ai');
  const refresh = flag('--refresh');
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
  } else if (command === 'map' && source === 'x28' && !file) {
    const { runX28Mapping } = await import('../lib/pipeline/mapping');
    const { openRouterClient } = await import('../lib/ai/openrouter');
    const ai = noAi ? null : openRouterClient({ model });
    const db = await database();
    const started = Date.now();
    const { report } = await runX28Mapping(db, { ai, refresh, log: message => console.log(message) });
    const { coverage, warnings, ...rest } = report;
    console.log(JSON.stringify(rest, null, 2));
    printCoverage(coverage);
    for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
    console.log(`x28 mapping finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } else if (command === 'coverage' && !source) {
    const { tagCoverage } = await import('../lib/pipeline/status');
    printCoverage(await tagCoverage(await database()));
  } else if (command === 'review' && source === 'x28' && file) {
    const { writeFile } = await import('node:fs/promises');
    const { tagCoverageRows } = await import('../lib/pipeline/status');
    const { writeCsv } = await import('../lib/taxonomy/csv');
    const rows = (await tagCoverageRows(await database())).filter(row => row.jobs >= minJobs);
    await writeFile(file, writeCsv(['tag_type', 'tag_id', 'tag_label', 'jobs', 'concept_id', 'concept_label', 'method', 'confidence', 'reviewed'],
      rows.map(row => ({ ...row, tag_label: row.label }))), 'utf8');
    console.log(`${rows.length} tags written to ${file}.`);
  } else if (command === 'status' && !source) {
    const { jobSummary } = await import('../lib/pipeline/status');
    console.log(JSON.stringify(await jobSummary(await database()), null, 2));
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
}

type Coverage = Awaited<ReturnType<typeof import('../lib/pipeline/status').tagCoverage>>;
function printCoverage(coverage: Coverage) {
  const percent = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : '–');
  console.table(coverage.types.map(type => ({
    type: type.tag_type, tags: type.distinct, mapped: `${type.mapped} (${percent(type.mapped, type.distinct)})`,
    occurrences: `${type.mapped_occurrences}/${type.occurrences} (${percent(type.mapped_occurrences, type.occurrences)})`,
    no_match: type.no_match, open: type.open, reviewed: type.reviewed,
    methods: Object.entries(type.by_method).map(([method, n]) => `${method} ${n}`).join(', '),
    'unreviewed ≥0.8 / 0.5–0.8 / <0.5': `${type.confidence.high} / ${type.confidence.medium} / ${type.confidence.low}`,
  })));
  console.log(`jobs: ${coverage.jobs}, with an x28 occupation: ${coverage.jobs_with_occupation} (${percent(coverage.jobs_with_occupation, coverage.jobs)}),`
    + ` with x28 skills: ${coverage.jobs_with_x28_skills} (${percent(coverage.jobs_with_x28_skills, coverage.jobs)})`);
}

main()
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => closeDatabase());
