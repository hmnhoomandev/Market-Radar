import Link from 'next/link';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { Info } from '../../components/info';
import { Icon } from '../../components/icons';
import type { ReactNode } from 'react';
import s from './quality.module.css';
import { currentDataset } from '../../../lib/data/dataset';
import { database, databaseEnabled } from '../../../lib/data/db';
import { one, type Query } from '../../../lib/query';
import { dayLabel, number } from '../../../lib/format';
import { recentRuns } from '../../../lib/pipeline/runs';
import { enrichmentStatus, jobSummary, openIssues, tagCoverage, type EnrichmentStatus, type JobSummary, type OpenIssues, type TagCoverage, type TagCoverageEntry } from '../../../lib/pipeline/status';
import { evaluateSpotChecks, type Evaluation, type ListScore, type ValueScore } from '../../../lib/pipeline/evaluate';
import { taxonomyStatus } from '../../../lib/taxonomy/status';
import { jobPath } from '../../../lib/metrics/jobs';
import { postingGaps, type PostingGaps } from '../../../lib/metrics/insights';
import { syncReferenceData } from './actions';
import { SourcesSection } from './sources';
import { AddData, ReviewUpload } from './upload';
import { readUpload } from '../../../lib/pipeline/uploads';
import { reviewUpload } from '../../../lib/pipeline/csv-ingest';
import { sourcesOverview } from '../../../lib/pipeline/sources';

const when = (value: Date | string | null) => value
  ? new Intl.DateTimeFormat('en-CH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Zurich' }).format(new Date(value))
  : '—';
const progress = (stats: Record<string, unknown>) => {
  if (typeof stats.phase !== 'string') return '';
  return [stats.phase, stats.page && stats.pages ? `${stats.page}/${stats.pages}` : ''].filter(Boolean).join(' ');
};

export default async function Quality({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { staff, db, kind } = await currentDataset();
  if (kind === 'demo') {
    const [jobs, gaps] = db ? await Promise.all([jobSummary(db), postingGaps(db)]) : [null, null];
    return <>
      <PageHead title="Data quality" data info="Coverage and missing values in the synthetic postings shown in this demo." />
      <Panel title="Demo dataset checks">
        {jobs && gaps ? <div className="metrics">
          <div className="metric"><span>Postings loaded</span><strong>{number(jobs.jobs)}</strong></div>
          <div className="metric"><span>IT postings counted</span><strong>{number(jobs.universe)}</strong></div>
          <div className="metric"><span>Beginner eligibility unstated</span><strong>{number(gaps.entryUnclear)}</strong><small>Of {number(gaps.jobs)} counted postings</small></div>
          <div className="metric"><span>Language requirement unstated</span><strong>{number(gaps.noLanguage)}</strong><small>Of {number(gaps.jobs)} counted postings</small></div>
        </div> : <p>The demo dataset is temporarily unavailable.</p>}
      </Panel>
    </>;
  }
  const role = staff?.role;
  const error = one(query, 'error');
  const done = one(query, 'done');
  const uploadId = one(query, 'upload');
  const data = role && databaseEnabled()
    ? await database().then(async db => ({ status: await taxonomyStatus(db), runs: await recentRuns(db, 15), jobs: await jobSummary(db), sources: await sourcesOverview(db), tags: await tagCoverage(db), enrichment: await enrichmentStatus(db), evaluation: await evaluateSpotChecks(db), issues: await openIssues(db), gaps: await postingGaps(db), upload: role === 'editor' && uploadId ? await readUpload(db, uploadId) : null }))
    : null;
  const counts = data?.status.counts;
  const esco = data?.status.versions.find(version => version.source === 'esco');
  const radar = data?.status.versions.find(version => version.source === 'radar');
  const escoRunning = data?.runs.some(run => run.kind === 'sync' && run.source === 'esco' && run.status === 'running' && !run.abandoned);

  return <><PageHead title="Data sources & quality" info="What came in, from which source and period, how much of it was new, and how far to trust it. This page is about the data, not the market; shares from a test sample describe the sample, not the Swiss market.">
    {role && <Link className="button" href="/review">Check postings</Link>}</PageHead>
    {error && <p className="notice" role="alert">{error}</p>}
    {done === 'loaded' && <p className="notice" role="status" data-tone="ok">Loaded {number(Number(one(query, 'n')) || 0)} new jobs from {one(query, 'source')}. The AI reads them in the next run.</p>}
    {done === 'catalogues' && <p className="notice" role="status" data-tone="ok">Catalogues loaded from config/.</p>}
    {done === 'esco-started' && <p className="notice" role="status" data-tone="ok">ESCO sync started. It takes about 30 minutes; reload this page to follow it.</p>}
    {role && !data && <Panel title="Storage unavailable"><p className="empty">Configure PostgreSQL or enable the local development database.</p></Panel>}
    {data && counts && <>
      <SourcesSection overview={data.sources} />
      {role === 'editor' && (data.upload
        ? <ReviewUpload upload={data.upload} review={await reviewUpload(await database(), data.upload)} />
        : <AddData known={data.sources.sources.map(row => ({ source: row.source, name: row.name }))} />)}
      <h2 className={s.sections}>Quality</h2>
      {data.jobs.jobs > 0 ? <Summary {...data} /> : <Panel title="No postings yet">
        <p className="empty">Load the x28 sample first: <code>npm run pipeline -- ingest x28 vendor-data/x28/&lt;file&gt;.json</code>, with the web server stopped.</p></Panel>}
      <h2 className={s.sections}>Details</h2>
      <X28Panel jobs={data.jobs} ingest={data.runs.find(run => run.kind === 'ingest' && run.source === 'x28' && run.status === 'ok')} />
      {data.jobs.jobs > 0 && <TagMappingPanel coverage={data.tags} run={data.runs.find(run => run.kind === 'map' && run.source === 'x28' && run.status === 'ok')} />}
      {data.jobs.jobs > 0 && <EnrichmentPanel status={data.enrichment} />}
      {data.jobs.jobs > 0 && <SpotCheckPanel evaluation={data.evaluation} />}
      {data.jobs.jobs > 0 && <IssuesPanel issues={data.issues} />}
      <Fold title="Reference data" open={Boolean(error || done)} note={`${esco?.version ?? 'ESCO not synced'} · ${number(counts.tech_tools)} tools and ${number(counts.soft_skills)} soft skills in our catalogues`}>
        <div className="metrics">
          {([['ESCO occupations', counts.occupations, `${number(counts.isco_groups)} ISCO groups`],
            ['ESCO skills', counts.esco_skills, `${number(counts.esco_hard)} hard · ${number(counts.esco_soft)} soft · ${number(counts.esco_language)} language`],
            ['Technology catalogue', counts.tech_tools, `tools in ${number(counts.tech_skills)} skills and ${number(counts.tech_categories)} categories · ${number(counts.esco_linked_to_catalogue)} linked to ESCO`],
            ['Soft-skill catalogue', counts.soft_skills, 'soft skills; ESCO transversal skills count as soft only when linked here'],
            ['Role families', counts.role_families, `${number(counts.role_family_members)} ESCO members`],
            ['Aliases', counts.aliases, 'spellings that map to a concept'],
          ] as const).map(([title, value, note]) => <div className="metric" key={title}><span>{title}</span><strong>{number(value)}</strong><small>{note}</small></div>)}
        </div>
        <div className="table-scroll"><table><thead><tr><th>Source</th><th>Version</th><th>Synced</th><th>Problems</th></tr></thead><tbody>
          {([['ESCO API', esco], ['Our catalogues (config/)', radar]] as const).map(([label, version]) => {
            const partial = Array.isArray(version?.stats.partial) ? version.stats.partial.length : 0;
            return <tr key={label}><td>{label}</td><td>{version?.version ?? 'Not synced'}</td><td>{when(version?.synced_at ?? null)}</td>
              <td>{version ? number(version.failures.length) : '—'}{partial ? ` · ${number(partial)} records without skill links` : ''}</td></tr>;
          })}
        </tbody></table></div>
        <div className="table-scroll"><table><thead><tr><th>Language</th><th>Occupations with a label</th><th>ESCO skills with a label</th></tr></thead><tbody>
          {data.status.languages.map(row => <tr key={row.lang}><td>{row.lang.toUpperCase()}</td><td>{number(row.occupations)} of {number(counts.occupations)}</td><td>{number(row.skills)} of {number(counts.esco_skills)}</td></tr>)}
        </tbody></table></div>
        {esco && esco.failures.length > 0 && <details><summary>ESCO records that could not be fetched ({esco.failures.length})</summary><ul>
          {(esco.failures as { request?: string; status?: number; message?: string }[]).slice(0, 50).map((failure, index) => <li key={index}>HTTP {failure.status} · {failure.request} · {failure.message}</li>)}
        </ul></details>}
        {radar && radar.failures.length > 0 && <details><summary>Catalogue warnings ({radar.failures.length})</summary><ul>
          {(radar.failures as string[]).map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
        {role === 'editor' && <form action={syncReferenceData} className="actions">
          <button name="target" value="catalogues">Load catalogues from config/</button>
          <button name="target" value="esco" disabled={escoRunning}>{escoRunning ? 'ESCO sync running…' : 'Sync ESCO (about 30 min, in the background)'}</button>
        </form>}
        <p className="footnote">The dependable path for a full ESCO sync is <code>npm run taxonomy -- sync esco</code>, then <code>npm run taxonomy -- sync catalogues</code>. With the embedded database, stop the web server first.</p>
      </Fold>
      <Fold title="Role families" note={`${number(counts.role_families)} families · ${number(counts.role_family_members)} ESCO members listed`}>
        <p>ESCO occupations in each family: an occupation listed in <code>config/role-family-members.csv</code>, otherwise the longest listed ISCO prefix of its code, otherwise Non-IT. A family that <em>refines</em> others has few or no ESCO occupations of its own: jobs reach it when the AI names it and the source names a family it refines.</p>
        <div className="table-scroll"><table><thead><tr><th>Family</th><th>IT</th><th>ESCO occupations</th><th>Refines</th></tr></thead><tbody>
          {data.status.families.map(family => <tr key={family.id}><td>{family.label_en}</td><td>{family.is_it ? 'yes' : 'no'}</td><td>{number(family.occupations)}</td>
            <td>{family.refines.map(id => data.status.families.find(other => other.id === id)?.label_en ?? id).join(', ') || '—'}</td></tr>)}
        </tbody></table></div>
      </Fold>
      <Fold title="Pipeline runs" note={data.runs[0] ? `latest: ${data.runs[0].kind} ${data.runs[0].source}, ${data.runs[0].abandoned ? 'abandoned' : data.runs[0].status}, ${when(data.runs[0].finished_at ?? data.runs[0].started_at)}` : 'none yet'}>
        {data.runs.length ? <div className="table-scroll"><table><thead><tr><th>Kind</th><th>Source</th><th>Status</th><th>Started</th><th>Finished</th><th>Warnings</th></tr></thead><tbody>
          {data.runs.map(run => <tr key={run.id}><td>{run.kind}</td><td>{run.source}</td>
            <td>{run.abandoned ? 'abandoned' : run.status}{run.status === 'running' && !run.abandoned && progress(run.stats) ? ` · ${progress(run.stats)}` : ''}</td>
            <td>{when(run.started_at)}</td><td>{when(run.finished_at)}</td><td>{number(run.warnings.length)}</td></tr>)}
        </tbody></table></div> : <p>No pipeline runs yet.</p>}
      </Fold>
    </>}
  </>;
}

type IngestStats = {
  records?: number; invalid?: number;
  jobs?: { loaded: number; new: number; updated: number; skipped_older: number };
  raw?: { new: number; unchanged: number };
  pii?: { texts_with_email: number; texts_with_phone: number };
};

function X28Panel({ jobs, ingest }: { jobs: JobSummary; ingest?: { input: string | null; finished_at: Date | null; stats: Record<string, unknown>; warnings: unknown[] } }) {
  if (!jobs.jobs) return <Fold title="x28 test sample" note="nothing loaded yet"><p>No x28 postings loaded yet. Run <code>npm run pipeline -- ingest x28 vendor-data/x28/&lt;file&gt;.json</code> with the web server stopped.</p></Fold>;
  const stats = (ingest?.stats ?? {}) as IngestStats;
  const share = (value: number) => `${Math.round((100 * value) / jobs.jobs)}%`;
  return <Fold title="x28 test sample" note={`${number(jobs.jobs)} loaded · ${number(jobs.universe)} counted · as of ${dayLabel(jobs.as_of)}`}>
    <p>Postings as loaded and cleaned (plan step 4), as of {dayLabel(jobs.as_of)}. The sample is 200 junior-filtered and 157 general postings, so its shares say nothing about the real market.</p>
    <div className="metrics">
      {([['Jobs loaded', jobs.jobs, `${number(jobs.universe)} in the universe: not deleted, not a duplicate, IT`],
        ['Through agencies', jobs.via_agency.total, `${number(jobs.via_agency.source_flag)} source flag · ${number(jobs.via_agency.agency_list)} agency list · ${number(jobs.via_agency.phrase)} client phrase`],
        ['Entry level', jobs.entry_level.yes, `${number(jobs.entry_level.no)} not entry level · ${number(jobs.entry_level.unknown)} unknown`],
        ['Open issues', jobs.open_issues, 'conflicts between the source, rules and AI'],
      ] as const).map(([title, value, note]) => <div className="metric" key={title}><span>{title}</span><strong>{number(value)}</strong><small>{note}</small></div>)}
    </div>
    <div className="table-scroll"><table><thead><tr><th>Outside the universe</th><th>Jobs</th><th>Why</th></tr></thead><tbody>
      <tr><td>Duplicate</td><td>{number(jobs.excluded.duplicate)}</td><td>same normalised title, company and day as an earlier job ({number(jobs.duplicate_groups)} groups)</td></tr>
      <tr><td>Non-IT</td><td>{number(jobs.excluded.non_it)}</td><td>{jobs.is_it_by_rule
        ? `every x28 occupation of the job belongs to Non-IT; ${number(jobs.is_it_by_rule)} jobs count as IT by default because none of their JOB tags has an occupation (generic titles, roles ESCO lacks); the AI step decides them`
        : 'every x28 occupation of the job belongs to Non-IT'}</td></tr>
      <tr><td>Deleted</td><td>{number(jobs.excluded.deleted)}</td><td>x28 marks the posting as deleted</td></tr>
    </tbody></table></div>
    <div className="table-scroll"><table><thead><tr><th>Flag</th><th>Jobs</th><th>Meaning</th></tr></thead><tbody>
      <tr><td>stale</td><td>{number(jobs.flags.stale)} ({share(jobs.flags.stale)})</td><td>created more than 365 days before the as-of date; a filter can exclude them</td></tr>
      <tr><td>multi_region</td><td>{number(jobs.flags.multi_region)}</td><td>more than 3 distinct cantons</td></tr>
      <tr><td>no_location</td><td>{number(jobs.flags.no_location)} ({share(jobs.flags.no_location)})</td><td>no geolocation; counted as canton “unknown”</td></tr>
      <tr><td>language_unknown</td><td>{number(jobs.flags.language_unknown)}</td><td>x28 gives no language or one other than DE, FR, IT, EN</td></tr>
    </tbody></table></div>
    {ingest && <p className="footnote">Last ingest: {ingest.input ?? 'file'}, {when(ingest.finished_at)}. {number(stats.records ?? 0)} records
      ({number(stats.invalid ?? 0)} unusable); {number(stats.jobs?.new ?? 0)} new and {number(stats.jobs?.updated ?? 0)} updated jobs
      {stats.jobs?.skipped_older ? `, ${number(stats.jobs.skipped_older)} older versions ignored` : ''}; {number(stats.raw?.new ?? 0)} new raw payloads.
      Personal data removed: e-mail addresses in {number(stats.pii?.texts_with_email ?? 0)} texts, phone numbers in {number(stats.pii?.texts_with_phone ?? 0)}.
      {ingest.warnings.length ? ` ${number(ingest.warnings.length)} warnings.` : ''}</p>}
    {ingest && ingest.warnings.length > 0 && <details><summary>Ingest warnings ({ingest.warnings.length})</summary><ul>
      {(ingest.warnings as string[]).slice(0, 100).map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
  </Fold>;
}

const typeNames: Record<string, string> = { JOB: 'JOB → occupation', SKILL: 'SKILL → skill', JOB_EXPERIENCE: 'JOB_EXPERIENCE → skill' };
type MapStats = { ai?: { model?: string | null; usage?: { calls: number; cost_usd: number } }; to_map?: number };

function TagMappingPanel({ coverage, run }: { coverage: TagCoverage; run?: { finished_at: Date | null; stats: Record<string, unknown> } }) {
  if (!coverage.types.some(type => type.distinct)) return null;
  const percent = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : '—');
  const stats = (run?.stats ?? {}) as MapStats;
  const label = (entry: TagCoverageEntry, type: string) => `${entry.label} (${type === 'JOB' ? 'JOB' : type === 'SKILL' ? 'SKILL' : 'EXP'})`;
  const unmapped = coverage.types.flatMap(type => type.top_unmapped.filter(entry => !entry.reviewed).map(entry => ({ ...entry, type: type.tag_type })))
    .sort((a, b) => b.jobs - a.jobs).slice(0, 12);
  const uncertain = coverage.types.flatMap(type => type.top_uncertain.map(entry => ({ ...entry, type: type.tag_type })))
    .sort((a, b) => b.jobs - a.jobs).slice(0, 12);
  return <Fold title="x28 tag mapping" note={`${tagShare(coverage)} of tag uses mapped · ${number(coverage.jobs_with_occupation)} of ${number(coverage.jobs)} jobs with an occupation`}>
    <p>x28 tags turned into ESCO occupations and skills or our catalogue entries (plan step 5): reviewed rows from <code>config/x28-tag-map.csv</code> first,
      then exact and alias matches, then local candidates with the AI&apos;s choice. Occurrences count each tag once per job.</p>
    <div className="metrics">
      {([['Jobs with an occupation', coverage.jobs_with_occupation, `of ${number(coverage.jobs)} x28 jobs (${percent(coverage.jobs_with_occupation, coverage.jobs)})`],
        ['Jobs with x28 skills', coverage.jobs_with_source_skills, `of ${number(coverage.jobs)} x28 jobs (${percent(coverage.jobs_with_source_skills, coverage.jobs)})`],
      ] as const).map(([title, value, note]) => <div className="metric" key={title}><span>{title}</span><strong>{number(value)}</strong><small>{note}</small></div>)}
    </div>
    <div className="table-scroll"><table><thead><tr><th>Tag type</th><th>Tags</th><th>Mapped</th><th>Occurrences covered</th><th>No concept</th><th>Reviewed</th><th>Method</th><th>Unreviewed ≥0.8 / 0.5–0.8 / &lt;0.5</th></tr></thead><tbody>
      {coverage.types.map(type => <tr key={type.tag_type}><td>{typeNames[type.tag_type] ?? type.tag_type}</td><td>{number(type.distinct)}</td>
        <td>{number(type.mapped)} ({percent(type.mapped, type.distinct)})</td>
        <td>{number(type.mapped_occurrences)} of {number(type.occurrences)} ({percent(type.mapped_occurrences, type.occurrences)})</td>
        <td>{number(type.no_match)}{type.open ? ` + ${number(type.open)} not tried` : ''}</td><td>{number(type.reviewed)}</td>
        <td>{Object.entries(type.by_method).map(([method, n]) => `${method} ${number(n)}`).join(' · ') || '—'}</td>
        <td>{number(type.confidence.high)} / {number(type.confidence.medium)} / {number(type.confidence.low)}</td></tr>)}
    </tbody></table></div>
    <div className="table-scroll"><table><thead><tr><th>Most frequent tags without a concept, not reviewed</th><th>Jobs</th></tr></thead><tbody>
      {unmapped.length ? unmapped.map(entry => <tr key={`${entry.type}:${entry.tag_id}`}><td>{label(entry, entry.type)}</td><td>{number(entry.jobs)}</td></tr>)
        : <tr><td colSpan={2}>None.</td></tr>}
    </tbody></table></div>
    <div className="table-scroll"><table><thead><tr><th>Most frequent automatic mappings below 0.8, not reviewed</th><th>Concept</th><th>Method</th><th>Confidence</th><th>Jobs</th></tr></thead><tbody>
      {uncertain.length ? uncertain.map(entry => <tr key={`${entry.type}:${entry.tag_id}`}><td>{label(entry, entry.type)}</td><td>{entry.concept_label ?? entry.concept_id}</td>
        <td>{entry.method}</td><td>{entry.confidence?.toFixed(2)}</td><td>{number(entry.jobs)}</td></tr>) : <tr><td colSpan={5}>None.</td></tr>}
    </tbody></table></div>
    <p className="footnote">Review: copy rows into <code>config/x28-tag-map.csv</code> (worksheet: <code>npm run pipeline -- review x28 &lt;file&gt;</code>), then run
      <code> npm run pipeline -- map x28</code> with the web server stopped.
      {run ? ` Last mapping run: ${when(run.finished_at)}${stats.ai?.usage?.calls ? `, ${number(stats.ai.usage.calls)} AI calls (${stats.ai.model ?? 'model'}), USD ${stats.ai.usage.cost_usd.toFixed(2)}` : ', no AI calls'}.` : ''}</p>
  </Fold>;
}

const fieldNames: Record<string, string> = {
  is_it: 'IT or not', role_family: 'Role family', occupation: 'Occupation', entry_level: 'Entry level', experience_min_years: 'Years of experience',
  education_level: 'Education', remote: 'Remote work', posting_language: 'Posting language', text_language: 'Posting language',
};
type EnrichStats = { usage?: { total?: { cost_usd: number } }; applied?: { tool_names: number; tool_names_mapped: number } | null };

function EnrichmentPanel({ status }: { status: EnrichmentStatus }) {
  const { comparison } = status;
  const percent = (value: number | null) => (value === null ? '—' : `${Math.round(100 * value)}%`);
  const share = (part: number, whole: number) => (whole ? percent(part / whole) : '—');
  const applied = comparison.models.find(model => model.model === status.applied?.model);
  if (!comparison.models.length) {
    return <Fold title="AI enrichment" note="no AI answers yet"><p>No AI answers yet. Run <code>npm run pipeline -- enrich</code> with the web server stopped.</p></Fold>;
  }
  const tools = (status.applied?.stats as EnrichStats | undefined)?.applied;
  return <Fold title="AI enrichment" note={applied ? `${applied.model} applied · ${number(applied.clean)} of ${number(status.texts)} texts passed every check · USD ${applied.cost_usd.toFixed(2)}` : 'answers stored for comparison only'}>
    <p>Each distinct posting text went once to each model (plan step 6), without personal data and only to providers that keep no data.
      The model never sees the source&apos;s values. Code checks every answer: each value needs a quote found in the posting, ids must exist,
      and IT status and role family must agree. A failing value is dropped, and the text is asked once more with the problems listed.
      Only the applied model&apos;s answers become AI values; the others are stored for comparison.</p>
    <div className="metrics">
      {([['Applied model', status.applied?.model ?? 'none', status.applied ? `answers of ${when(status.applied.finished_at)}` : 'enriched for comparison only'],
        ['Texts answered', applied ? `${number(applied.texts)} / ${number(status.texts)}` : '—', applied ? `${number(applied.clean)} passed every check · ${number(applied.failed)} without an answer` : ''],
        ['Check failures', number(status.issues.invalid_ai), 'jobs with an open invalid_ai issue: some value was dropped'],
        ['Cost', applied ? `USD ${applied.cost_usd.toFixed(2)}` : '—', `all models: USD ${comparison.models.reduce((sum, model) => sum + model.cost_usd, 0).toFixed(2)}`],
      ] as const).map(([title, value, note]) => <div className="metric" key={title}><span>{title}</span><strong>{value}</strong><small>{note}</small></div>)}
    </div>
    <div className="table-scroll"><table><thead><tr><th>Field (jobs not deleted, not duplicates)</th><th>Agree</th><th>AI refines</th><th>AI only</th><th>Source only</th><th>Conflict</th><th>None</th></tr></thead><tbody>
      {status.fields.map(field => <tr key={field.field}><td>{fieldNames[field.field] ?? field.field}</td><td>{number(field.agree)}</td><td>{number(field.refined)}</td>
        <td>{number(field.ai_only)}</td><td>{number(field.source_only)}</td><td>{number(field.conflict)}</td><td>{number(field.none)}</td></tr>)}
    </tbody></table></div>
    <p className="footnote">Open issues: {number(status.issues.conflict)} conflicts between the source and the AI, {number(status.issues.consistency)} inconsistent answers
      (for example an entry-level job that asks for 3 or more years).{tools ? ` Tool names: ${number(tools.tool_names_mapped)} of ${number(tools.tool_names)} distinct names found in our catalogue or ESCO.` : ''}</p>
    <div className="table-scroll"><table><thead><tr><th>Model</th><th>Texts</th><th>All checks passed</th><th>Values dropped</th><th>No answer</th><th>Tokens in / out per request</th><th>USD</th>
      {Object.keys(comparison.models[0].source).map(field => <th key={field}>Agrees with the source: {fieldNames[field] ?? field}</th>)}</tr></thead><tbody>
      {comparison.models.map(model => <tr key={model.model}><td>{model.model}{model.model === status.applied?.model ? ' (applied)' : ''}</td>
        <td>{number(model.texts)}</td><td>{number(model.clean)}</td><td>{number(model.with_errors)}</td><td>{number(model.failed)}</td>
        <td>{model.requests ? `${number(Math.round(model.input_tokens / model.requests))} / ${number(Math.round(model.output_tokens / model.requests))}` : '—'}</td>
        <td>{model.cost_usd.toFixed(2)}</td>
        {Object.entries(model.source).map(([field, { agree, compared }]) => <td key={field}>{share(agree, compared)} of {number(compared)}</td>)}</tr>)}
    </tbody></table></div>
    {comparison.pairs.length > 0 && <div className="table-scroll"><table><thead><tr><th>Models compared</th><th>Texts</th>
      {Object.keys(comparison.pairs[0].fields).map(field => <th key={field}>{fieldNames[field] ?? field}</th>)}<th>Tools</th><th>Languages</th><th>Soft skills</th></tr></thead><tbody>
      {comparison.pairs.map(pair => <tr key={`${pair.a} ${pair.b}`}><td>{pair.a} × {pair.b}</td><td>{number(pair.texts)}</td>
        {Object.entries(pair.fields).map(([field, value]) => <td key={field}>{percent(value)}</td>)}
        <td>{percent(pair.tools)}</td><td>{percent(pair.languages)}</td><td>{percent(pair.soft_skills)}</td></tr>)}
    </tbody></table></div>}
    {comparison.pairs.length > 0 && <p className="footnote">Fields: the share of texts where both models give the same value, “not stated” included.
      Lists: the average overlap (shared items ÷ all items named by either model). Agreement is not accuracy: the spot check below measures that.</p>}
    <div className="table-scroll"><table><thead><tr><th>Tool names the applied model found that match no skill</th><th>Texts</th></tr></thead><tbody>
      {status.unknown_terms.length ? status.unknown_terms.map(term => <tr key={term.term}><td>{term.term}</td><td>{number(term.count)}</td></tr>)
        : <tr><td colSpan={2}>None.</td></tr>}
    </tbody></table></div>
    <p className="footnote">Enrich: <code>npm run pipeline -- enrich [--model M]</code>; compare without applying: <code>--no-apply</code>;
      the comparison in the terminal: <code>npm run pipeline -- models</code>. Answers are cached by text, model and prompt version ({comparison.prompt_version}).</p>
  </Fold>;
}

const percent = (value: number | null) => (value === null ? '—' : `${Math.round(100 * value)}%`);
const valueCell = (score: ValueScore | null) => (score ? `${percent(score.accuracy)} (${number(score.right)} of ${number(score.right + score.wrong + score.missed)})` : 'n/a');
const listCell = (score: ListScore) => `${percent(score.precision)} / ${percent(score.recall)}`;
const scoredFields: Record<string, string> = {
  is_it: 'IT job', role_family: 'Role family', entry_level: 'Entry level', experience_min_years: 'Years of experience', education_level: 'Education',
  remote: 'Remote work', skills: 'Technical skills', soft_skills: 'Soft skills', languages: 'Spoken languages',
};

const issueKinds: Record<string, string> = {
  conflict: 'the source and the AI disagree; the resolved value follows data-model §4',
  consistency: 'values of one job contradict each other, e.g. entry level with 3+ years of experience',
  invalid_ai: 'an AI value failed a code check and was dropped',
  unmapped_tag: 'an x28 tag in 3 or more jobs has no concept yet',
};
const shown = (value: unknown) => (value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value));

function IssuesPanel({ issues }: { issues: OpenIssues }) {
  const total = issues.byKind.reduce((sum, row) => sum + row.count, 0);
  if (!total) return <Fold title="Open issues" note="none open"><p>No open issues.</p></Fold>;
  return <Fold title="Open issues" note={`${number(total)} open`}>
    <p>{number(total)} open issues, by kind and field. They are reported, not fixed automatically: a reviewer decides through the spot check, a reviewed mapping row or a correction.</p>
    <div className="table-scroll"><table><thead><tr><th>Kind</th><th>Field</th><th>Open</th><th>Meaning</th></tr></thead><tbody>
      {issues.byKind.map(row => <tr key={`${row.kind}-${row.field}`}><td>{row.kind}</td><td>{row.field ?? '—'}</td><td>{number(row.count)}</td><td>{issueKinds[row.kind] ?? ''}</td></tr>)}
    </tbody></table></div>
    {issues.examples.length > 0 && <details><summary>Latest {issues.examples.length} issues about jobs</summary>
      <div className="table-scroll"><table><thead><tr><th>Job</th><th>Kind</th><th>Field</th><th>Source</th><th>AI</th><th>Resolved</th></tr></thead><tbody>
        {issues.examples.map((row, index) => <tr key={index}><td>{row.job_id ? <Link href={jobPath(row.job_id)} prefetch={false}>{row.title ?? row.job_id}</Link> : row.title ?? '—'}<small>{row.job_id}</small></td><td>{row.kind}</td><td>{row.field ?? '—'}</td>
          <td>{shown(row.detail.source ?? row.detail.x28)}</td><td>{shown(row.detail.ai)}</td><td>{shown(row.detail.resolved)}</td></tr>)}
      </tbody></table></div></details>}
  </Fold>;
}

function SpotCheckPanel({ evaluation }: { evaluation: Evaluation }) {
  if (!evaluation.reviewed_jobs) {
    return <Fold title="Spot check" note="not done yet"><p>No postings checked yet. Check the 20 postings on <Link className="text-link" href="/review">/review</Link> (about 30–40 minutes);
      the accuracy per field for the AI and the source appears here (also <code>npm run evaluate</code>).</p></Fold>;
  }
  const ai = pooled(evaluation, 'ai');
  return <Fold title="Spot check" note={`${number(evaluation.reviewed_jobs)} postings checked · AI right on ${share(ai.right, ai.judged)} of values`}>
    <p>{number(evaluation.reviewed_jobs)} postings checked on <Link className="text-link" href="/review">/review</Link> by {number(evaluation.reviewers.length)} {evaluation.reviewers.length === 1 ? 'reviewer' : 'reviewers'} (plan step 7; a posting checked twice counts once, with the first verdicts).
      Values: the share of postings where the value is the correct one (“not stated” included). Lists: precision (named items that are right) /
      recall (right items that were named, out of all right items the AI or the source named). A source gives no experience, education or remote work.</p>
    <div className="table-scroll"><table><thead><tr><th>Value</th><th>Source</th><th>AI ({evaluation.applied_model ?? 'applied model'})</th></tr></thead><tbody>
      {evaluation.values.map(row => <tr key={row.field}><td>{scoredFields[row.field] ?? row.field}</td><td>{valueCell(row.source)}</td><td>{valueCell(row.ai)}</td></tr>)}
    </tbody></table></div>
    <div className="table-scroll"><table><thead><tr><th>List</th><th>Source precision / recall</th><th>AI precision / recall</th><th>Items judged (right · wrong · missed by AI)</th></tr></thead><tbody>
      {evaluation.lists.map(row => <tr key={row.field}><td>{scoredFields[row.field] ?? row.field}</td><td>{listCell(row.source)}</td><td>{listCell(row.ai)}</td>
        <td>{number(row.ai.right)} · {number(row.ai.wrong)} · {number(row.ai.missed)}</td></tr>)}
    </tbody></table></div>
    {evaluation.models.length > 1 && <div className="table-scroll"><table><thead><tr><th>Model, scored on the same truth</th><th>Postings</th>
      {evaluation.values.map(row => <th key={row.field}>{scoredFields[row.field]}</th>)}{evaluation.lists.map(row => <th key={row.field}>{scoredFields[row.field]} P / R</th>)}</tr></thead><tbody>
      {evaluation.models.map(model => <tr key={model.model}><td>{model.model}</td><td>{number(model.jobs)}</td>
        {evaluation.values.map(row => <td key={row.field}>{percent(model.values[row.field].accuracy)}</td>)}
        {evaluation.lists.map(row => <td key={row.field}>{listCell(model.lists[row.field])}{model.lists[row.field].unjudged ? ` (+${number(model.lists[row.field].unjudged)} unjudged)` : ''}</td>)}</tr>)}
    </tbody></table></div>}
  </Fold>;
}

// Summary and folds ------------------------------------------------------------------------------------

const share = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : '—');
const tagShare = (coverage: TagCoverage) => share(
  coverage.types.reduce((sum, type) => sum + type.mapped_occurrences, 0), coverage.types.reduce((sum, type) => sum + type.occurrences, 0));
/** Spot-check verdicts on single values (not lists), pooled over the fields a source gives. */
function pooled(evaluation: Evaluation, source: 'ai' | 'source') {
  const scores = evaluation.values.map(row => row[source]).filter((score): score is ValueScore => Boolean(score));
  const right = scores.reduce((sum, score) => sum + score.right, 0);
  return { right, judged: scores.reduce((sum, score) => sum + score.right + score.wrong + score.missed, 0), fields: scores.length };
}

/** A section with its title and a one-line status; the details open on demand. */
function Fold({ title, note, open, children }: { title: string; note: string; open?: boolean; children: ReactNode }) {
  return <details className={`panel ${s.fold}`} open={open}>
    <summary><Icon name="chevron" size={16} className={s.chevron} /><h2>{title}</h2><span>{note}</span></summary>
    <div className={s.body}>{children}</div>
  </details>;
}

/** One summary figure: a label with its ⓘ, the number and one short line (the Overview's key figures, redesign step 6). */
function Figure({ label, value, sub, info, link }: { label: string; value: string; sub: ReactNode; info: ReactNode; link?: ReactNode }) {
  return <div className={s.card}>
    <span className={s.cardLabel}>{label}<Info label={`About “${label}”`}>{info}</Info></span>
    <strong>{value}</strong>
    <small>{sub}</small>
    {link}
  </div>;
}

/** The five numbers first (docs/restructure-plan.md, /quality): loaded, kept, mapped, AI accuracy, open issues. */
function Summary({ jobs, tags, evaluation, issues, gaps }: { jobs: JobSummary; tags: TagCoverage; evaluation: Evaluation; issues: OpenIssues; gaps: PostingGaps }) {
  const ai = pooled(evaluation, 'ai');
  const src = pooled(evaluation, 'source');
  const open = (kind: string) => issues.byKind.filter(row => row.kind === kind).reduce((sum, row) => sum + row.count, 0);
  const total = issues.byKind.reduce((sum, row) => sum + row.count, 0);
  return <>
    <section className={s.summary} aria-label="Summary">
      <Figure label="Loaded" value={number(jobs.jobs)} sub={`as of ${dayLabel(jobs.as_of)}`}
        info={<>x28 test postings, as of {dayLabel(jobs.as_of)}. The sample mixes 200 junior-filtered and 157 general postings, so its shares describe the sample, not the Swiss market.</>} />
      <Figure label="Counted" value={number(jobs.universe)} sub={`${share(jobs.universe, jobs.jobs)} of loaded`}
        info={<>IT jobs we count: {number(jobs.excluded.non_it)} not IT · {number(jobs.excluded.duplicate)} duplicates · {number(jobs.excluded.deleted)} removed at the source.</>} />
      <Figure label="Mapped" value={tagShare(tags)} sub={`${number(tags.jobs_with_occupation)} of ${number(tags.jobs)} jobs with an occupation`}
        info="Share of x28 tag uses that map to ESCO or our catalogue." />
      <Figure label="AI accuracy" value={evaluation.reviewed_jobs ? share(ai.right, ai.judged) : '—'}
        sub={evaluation.reviewed_jobs ? `on ${number(evaluation.reviewed_jobs)} checked postings · source ${share(src.right, src.judged)}` : 'not measured yet'}
        info={evaluation.reviewed_jobs
          ? <>{number(ai.right)} of {number(ai.judged)} values right on {number(evaluation.reviewed_jobs)} postings checked by hand; the source {share(src.right, src.judged)} on the {src.fields} fields it gives.</>
          : 'Check 20 postings by hand to measure how often the AI and the source are right.'}
        link={<Link className={s.cardLink} href="/review">{evaluation.reviewed_jobs ? 'Check more postings' : 'Start the spot check'}<Icon name="arrow" size={14} className="go" /></Link>} />
      <Figure label="Open issues" value={number(total)} sub={`${number(open('conflict'))} source and AI disagree`}
        info={<>{number(open('conflict'))} the source and the AI disagree (the AI wins) · {number(open('unmapped_tag'))} tags without a concept · {number(open('consistency'))} contradictions · {number(open('invalid_ai'))} failed checks.</>} />
      <Figure label="Beginners unstated" value={share(gaps.entryUnclear, gaps.jobs)} sub={`${number(gaps.entryUnclear)} of ${number(gaps.jobs)} counted jobs`}
        info={<>Postings that say nothing about whether beginners are welcome. Also unsaid: {number(gaps.noLanguage)} name no required language, and {number(gaps.viaAgency)} come through agencies that do not name the employer.</>} />
    </section>
  </>;
}
