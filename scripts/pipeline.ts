// Pipeline commands (docs/mvp-plan.md step 4 onwards):
//   npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD] [--preview]
//                                                                load an x28 export into the raw layer and the star,
//                                                                after the intake gate; --preview only reports what would happen
//   npm run pipeline -- ingest csv <file> --source <name> [--name "Label"] [--it-only] [--map field=Column]... [--delimiter ;]
//                                                                [--as-of YYYY-MM-DD] [--preview]
//                                                                load a CSV file of another provider. The columns are matched
//                                                                by name the first time (--map overrides) and saved for the source
//   npm run pipeline -- count techmap --since YYYY-MM-DD [--until D] [--country ch] [--level beginner|all|Word,…] [--title T]
//                                                                how many postings match, for one request: look before fetching
//   npm run pipeline -- fetch techmap --since YYYY-MM-DD [same filters] [--pages N] [--quota N] [--out file]
//                                                                ask TechMap (RapidAPI, key RAPIDAPI_KEY in .env.local) for the
//                                                                IT postings for beginners (by default) of Switzerland, 10 to a
//                                                                page, and save the answers to a file (default vendor-data/techmap/).
//                                                                Every request is counted for the month and stops at the quota
//                                                                (default 100 = the free plan); --pages is 5 by default
//   npm run pipeline -- ingest techmap <file> [--as-of YYYY-MM-DD] [--preview]
//                                                                load such a file through the gate; asks nothing of the API
//   npm run pipeline -- quota techmap                            how many requests this month has used
//   npm run pipeline -- status                                   show what the data holds now, every source
//   npm run pipeline -- map x28 [--no-ai] [--refresh] [--model M] map x28 tags to concepts (step 5), then re-project
//   npm run pipeline -- coverage                                 show how far the tag map covers the loaded tags
//   npm run pipeline -- review x28 <file> [--min-jobs N]         write the current map as a CSV worksheet for review;
//                                                                reviewed rows go to config/x28-tag-map.csv
//   npm run pipeline -- enrich [--model M] [--limit N] [--force] [--no-apply] [--concurrency N] [--estimate] [--yes]
//                                                                AI enrichment (step 6): ask the model about every text
//                                                                not answered yet, then apply its answers (unless
//                                                                --no-apply, to compare models without using them;
//                                                                --limit 0 applies stored answers without asking).
//                                                                It first prints how many texts it would read and about what
//                                                                that costs, and checks the key's remaining limit; --estimate
//                                                                stops there, and more than 25 texts need --yes
//   npm run pipeline -- reapply                                  apply a changed agency list (after `taxonomy sync catalogues`)
//                                                                or changed decided titles to the stored jobs, without the AI
//   npm run pipeline -- models                                   compare the models' stored answers
// The AI step needs OPENROUTER_API_KEY in .env.local; OPENROUTER_MODEL overrides the default model.
// Needs a database: DATABASE_URL, or LOCAL_DATABASE=1 for the embedded one (stop `next dev` first: the
// embedded database allows one process at a time). Load the reference data first (npm run taxonomy).
// x28 files stay in vendor-data/x28/, which Git ignores (plan D12).

import { closeDatabase, database, refreshStatistics } from '../lib/data/db';

const usage = 'Usage: npm run pipeline -- ingest csv <file> --source <name> [--name L] [--it-only] [--map field=Column] [--delimiter ;] [--preview] | ingest x28 <file> [--as-of YYYY-MM-DD] [--preview] | count techmap --since YYYY-MM-DD | fetch techmap --since YYYY-MM-DD [--until D] [--country ch] [--level beginner|all] [--pages N] [--quota N] [--title T] [--out file] | ingest techmap <file> [--as-of YYYY-MM-DD] [--preview] | quota techmap | status | map x28 [--no-ai] [--refresh] [--model M] | reapply'
  + ' | coverage | review x28 <file> [--min-jobs N]'
  + ' | enrich [--model M] [--limit N] [--force] [--no-apply] [--concurrency N] [--estimate] [--yes] | models';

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
  const limit = option('--limit');
  const concurrency = option('--concurrency');
  const force = flag('--force');
  const noApply = flag('--no-apply');
  const noAi = flag('--no-ai');
  const refresh = flag('--refresh');
  const preview = flag('--preview');
  const itOnly = flag('--it-only');
  const sourceName = option('--source');
  const label = option('--name');
  const delimiter = option('--delimiter');
  const since = option('--since');
  const pages = option('--pages');
  const quotaOption = option('--quota');
  const title = option('--title');
  const out = option('--out');
  const until = option('--until');
  const country = option('--country');
  const level = option('--level') ?? 'beginner';
  const maps: string[] = [];
  for (let index = args.indexOf('--map'); index >= 0; index = args.indexOf('--map')) maps.push(...args.splice(index, 2).slice(1));
  const estimateOnly = flag('--estimate');
  const yes = flag('--yes');
  const [command, source, file] = args;
  if (command === 'ingest' && source === 'csv' && file) {
    const { readFile } = await import('node:fs/promises');
    const { basename } = await import('node:path');
    const { adaptPlan, planCsv } = await import('../lib/pipeline/csv-ingest');
    const { ingestJobs, previewJobs } = await import('../lib/pipeline/load-generic');
    if (!sourceName) throw new Error('--source <name> says which source the file belongs to.');
    const db = await database();
    const given = maps.length ? Object.fromEntries(maps.map(item => { const [field, ...column] = item.split('='); return [field, column.join('=')]; })) : undefined;
    const plan = await planCsv(db, await readFile(file, 'utf8'), { source: sourceName, mapping: given, delimiter });
    console.log(`Columns (${plan.from}): ${Object.entries(plan.mapping).map(([field, column]) => `${field} <- ${column}`).join(', ') || 'none matched'}`);
    if (plan.missing.length) throw new Error(`No column for: ${plan.missing.join(', ')}. Give one with --map field=Column.`);
    const adapted = await adaptPlan(db, plan, sourceName);
    const options = { input: basename(file), asOf, profile: { name: label ?? sourceName, kind: 'file' as const, itOnly, delimiter: plan.table.delimiter, mapping: plan.mapping as Record<string, string> } };
    const started = Date.now();
    if (preview) {
      const { report, warnings } = await previewJobs(db, sourceName, adapted, options);
      console.log(JSON.stringify(report, null, 2));
      for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
      console.log(`Preview only: nothing was written (${((Date.now() - started) / 1000).toFixed(1)} s).`);
      return;
    }
    const { report, warnings } = await ingestJobs(db, sourceName, adapted, options);
    await refreshStatistics(db);
    console.log(JSON.stringify(report, null, 2));
    for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
    console.log(`${sourceName} load finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } else if (command === 'quota' && source === 'techmap' && !file) {
    const { TECHMAP_MONTHLY_REQUESTS, TECHMAP_SOURCE, requestsLeft, requestsUsed, usageMonth } = await import('../lib/sources/techmap/client');
    const db = await database();
    const used = await requestsUsed(db, TECHMAP_SOURCE);
    const left = await requestsLeft(db, TECHMAP_SOURCE, Number(quotaOption ?? TECHMAP_MONTHLY_REQUESTS));
    console.log(`TechMap: ${left} requests left; ${used} counted in ${usageMonth()} (UTC).`);
  } else if ((command === 'fetch' || command === 'count') && source === 'techmap' && !file) {
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { dirname } = await import('node:path');
    const { TECHMAP_BEGINNER_LEVELS, countTechmap, fetchTechmap } = await import('../lib/sources/techmap/client');
    if (!since) throw new Error('--since YYYY-MM-DD says from which day to ask.');
    const key = process.env.RAPIDAPI_KEY;
    console.log(`RAPIDAPI_KEY set: ${Boolean(key)}`);
    if (!key) throw new Error('RAPIDAPI_KEY is not set in .env.local.');
    const db = await database();
    const query = { key, since, until, country, title, level: level === 'all' ? undefined : level === 'beginner' ? TECHMAP_BEGINNER_LEVELS : level, quota: quotaOption === undefined ? undefined : Number(quotaOption) };
    if (command === 'count') {
      const { total, used, quota } = await countTechmap(db, query);
      console.log(`${total} postings match (${Math.ceil(total / 10)} requests to fetch all). This month ${used} of ${quota} requests used.`);
      return;
    }
    const result = await fetchTechmap(db, { ...query, maxPages: Number(pages ?? 5) });
    console.log(`Requests sent: ${result.requests}; this month ${result.used} of ${result.quota}; postings received: ${result.postings.length}; stopped: ${result.stopped}.`);
    if (result.postings.length) {
      // The name says when the file holds beginner postings only; the load marks them (docs/guided-data-plan.md §9).
      const only = query.level === TECHMAP_BEGINNER_LEVELS ? '-beginner' : '';
      const target = out ?? `vendor-data/techmap/${new Date().toISOString().slice(0, 10)}${only}-since-${since}.json`;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, JSON.stringify(result.postings), 'utf8');
      console.log(`Saved to ${target}. Load it with: ingest techmap ${target}`);
    }
    if (result.error) throw new Error(result.error);
  } else if (command === 'ingest' && source === 'techmap' && file) {
    const { readFile } = await import('node:fs/promises');
    const { basename } = await import('node:path');
    const { adaptTechmap } = await import('../lib/sources/techmap/adapter');
    const { readPlaceLookup } = await import('../lib/sources/csv/lookup');
    const { ingestJobs, previewJobs } = await import('../lib/pipeline/load-generic');
    const { TECHMAP_SOURCE } = await import('../lib/sources/techmap/client');
    const db = await database();
    const adapted = adaptTechmap(JSON.parse(await readFile(file, 'utf8')), { source: TECHMAP_SOURCE, lookup: await readPlaceLookup(db) });
    const beginnersOnly = basename(file).includes('-beginner-since-');
    const options = { input: basename(file), asOf, beginnersOnly, profile: { name: 'TechMap', kind: 'api' as const, itOnly: false } };
    const started = Date.now();
    if (preview) {
      const { report, warnings } = await previewJobs(db, TECHMAP_SOURCE, adapted, options);
      console.log(JSON.stringify(report, null, 2));
      for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
      console.log(`Preview only: nothing was written (${((Date.now() - started) / 1000).toFixed(1)} s).`);
      return;
    }
    const { report, warnings } = await ingestJobs(db, TECHMAP_SOURCE, adapted, options);
    await refreshStatistics(db);
    console.log(JSON.stringify(report, null, 2));
    for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
    console.log(`TechMap load finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } else if (command === 'ingest' && source === 'x28' && file) {
    const { readX28File } = await import('../lib/sources/x28/adapter');
    const { ingestX28, previewX28 } = await import('../lib/pipeline/load');
    const records = await readX28File(file);
    const db = await database();
    const started = Date.now();
    if (preview) {
      const { report, warnings } = await previewX28(db, records, { input: file, asOf });
      console.log(JSON.stringify(report, null, 2));
      for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
      console.log(`Preview only: nothing was written (${((Date.now() - started) / 1000).toFixed(1)} s).`);
      return;
    }
    const { report, warnings } = await ingestX28(db, records, { input: file, asOf });
    await refreshStatistics(db);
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
    await refreshStatistics(db);
    const { coverage, warnings, ...rest } = report;
    console.log(JSON.stringify(rest, null, 2));
    printCoverage(coverage);
    for (const warning of warnings.slice(0, 30)) console.log(`warning: ${warning}`);
    console.log(`x28 mapping finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } else if (command === 'enrich' && !source) {
    const { estimateEnrichment, runEnrichment } = await import('../lib/pipeline/enrich');
    const { configuredModel, emptyUsage, keyStatus, openRouterClient } = await import('../lib/ai/openrouter');
    const count = (name: string, value: string | undefined, min: number) => {
      if (value === undefined) return undefined;
      if (!/^\d+$/.test(value) || Number(value) < min) throw new Error(`${name} needs a whole number of ${min} or more.`);
      return Number(value);
    };
    const maxTexts = count('--limit', limit, 0);
    const db = await database();
    // What the run would read and cost, before anything is asked. A run over more than 25 texts has to be confirmed with --yes.
    const estimate = await estimateEnrichment(db, model ?? configuredModel(), { force, limit: maxTexts });
    console.log(`${estimate.model}, prompt ${estimate.prompt_version}: ${estimate.texts} texts, ${estimate.answered} answered before, ${estimate.to_read} to read; `
      + `about USD ${estimate.estimated_usd.toFixed(2)} (${estimate.per_text_usd.toFixed(4)} a text, ${estimate.basis === 'history' ? "from this model's earlier answers" : 'assumed, no earlier answers'}).`);
    if (estimateOnly) return;
    // --limit 0 only applies stored answers, so it needs no key.
    if (maxTexts !== 0 && estimate.to_read > 0) {
      const { limit: keyLimit, remaining } = await keyStatus();
      console.log(remaining === null ? 'The key has no spending limit.' : `The key has USD ${remaining.toFixed(2)} left of its limit of USD ${keyLimit?.toFixed(2)}.`);
      if (remaining !== null && estimate.estimated_usd > remaining) throw new Error('The estimate is more than the key has left: raise the limit, or read fewer texts with --limit.');
      if (estimate.to_read > 25 && !yes) {
        console.log('Nothing was asked. Run again with --yes to read these texts, or with --limit N to read fewer.');
        process.exitCode = 1;
        return;
      }
    }
    const ai = maxTexts === 0
      ? { model: model ?? configuredModel(), usage: emptyUsage(), chat: async () => { throw new Error('No requests with --limit 0.'); } }
      : openRouterClient({ model });
    const started = Date.now();
    const { report } = await runEnrichment(db, {
      ai, apply: !noApply, force, log: message => console.log(message), limit: maxTexts, concurrency: count('--concurrency', concurrency, 1),
    });
    if (!noApply) await refreshStatistics(db);
    console.log(JSON.stringify(report, null, 2));
    console.log(`Enrichment finished in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  } else if (command === 'reapply' && !source) {
    const { reapplyRules } = await import('../lib/pipeline/reapply');
    const db = await database();
    console.log(JSON.stringify(await reapplyRules(db), null, 2));
    await refreshStatistics(db);
  } else if (command === 'models' && !source) {
    const { compareModels } = await import('../lib/pipeline/enrich');
    const { models, pairs, prompt_version } = await compareModels(await database());
    const percent = (value: number | null) => (value === null ? '–' : `${Math.round(100 * value)}%`);
    console.log(`prompt ${prompt_version}`);
    console.table(models.map(row => ({
      model: row.model, texts: row.texts, clean: row.clean, with_errors: row.with_errors, failed: row.failed,
      'tokens in/out per request': row.requests ? `${Math.round(row.input_tokens / row.requests)} / ${Math.round(row.output_tokens / row.requests)}` : '–',
      usd: row.cost_usd.toFixed(3),
      ...Object.fromEntries(Object.entries(row.source).map(([field, { agree, compared }]) => [`source ${field}`, `${percent(compared ? agree / compared : null)} of ${compared}`])),
    })));
    if (!pairs.length) console.log('One model only: enrich with another (--model M --no-apply) to compare.');
    else console.table(pairs.map(pair => ({
      pair: `${pair.a} × ${pair.b}`, texts: pair.texts,
      ...Object.fromEntries(Object.entries(pair.fields).map(([field, value]) => [field, percent(value)])),
      tools: percent(pair.tools), languages: percent(pair.languages), soft_skills: percent(pair.soft_skills),
    })));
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
    + ` with x28 skills: ${coverage.jobs_with_source_skills} (${percent(coverage.jobs_with_source_skills, coverage.jobs)})`);
}

// Close first, then set the failure code: PGlite writes process.exitCode itself while it runs and when it closes.
main()
  .finally(() => closeDatabase())
  .catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
