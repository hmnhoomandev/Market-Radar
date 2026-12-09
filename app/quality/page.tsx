import Link from 'next/link';
import Shell from '../shell';
import { staffRole } from '../../lib/access';
import { database, databaseEnabled } from '../../lib/db';
import { one, type Query } from '../../lib/analytics';
import { number } from '../../lib/market';
import { recentRuns } from '../../lib/pipeline/runs';
import { jobSummary, tagCoverage, type JobSummary, type TagCoverage, type TagCoverageEntry } from '../../lib/pipeline/status';
import { taxonomyStatus } from '../../lib/taxonomy/status';
import { syncReferenceData } from './actions';

const when = (value: Date | string | null) => value
  ? new Intl.DateTimeFormat('en-CH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Zurich' }).format(new Date(value))
  : '—';
const progress = (stats: Record<string, unknown>) => {
  if (typeof stats.phase !== 'string') return '';
  return [stats.phase, stats.page && stats.pages ? `${stats.page}/${stats.pages}` : ''].filter(Boolean).join(' ');
};

export default async function Quality({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const role = await staffRole();
  const error = one(query, 'error');
  const done = one(query, 'done');
  const data = role && databaseEnabled()
    ? await database().then(async db => ({ status: await taxonomyStatus(db), runs: await recentRuns(db, 15), jobs: await jobSummary(db), tags: await tagCoverage(db) }))
    : null;
  const counts = data?.status.counts;
  const esco = data?.status.versions.find(version => version.source === 'esco');
  const radar = data?.status.versions.find(version => version.source === 'radar');
  const escoRunning = data?.runs.some(run => run.kind === 'sync' && run.source === 'esco' && run.status === 'running' && !run.abandoned);

  return <Shell path="/quality"><div className="hero"><div><p className="eyebrow">MVP SKELETON · X28 TEST SAMPLE</p><h1>Data quality<span>.</span></h1>
    <p>Reference data, the x28 sample, pipeline runs and checks behind the Market Radar MVP. Mapping coverage, AI agreement and spot-check accuracy follow in the next steps.</p></div></div>
    {error && <p className="notice" role="alert">{error}</p>}
    {done === 'catalogues' && <p className="notice" role="status">Catalogues loaded from config/.</p>}
    {done === 'esco-started' && <p className="notice" role="status">ESCO sync started. It takes about 30 minutes; reload this page to follow it.</p>}
    {!role && <section className="panel"><h2>Staff access</h2><p>This page is for signed-in staff.</p><Link className="text-link" href="/studio">Sign in through Data Studio</Link></section>}
    {role && !data && <section className="panel"><h2>Storage unavailable</h2><p>Configure PostgreSQL or enable the local development database.</p></section>}
    {data && counts && <>
      <section className="panel"><h2>Reference data</h2>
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
      </section>
      <section className="panel"><h2>Role families</h2>
        <p>ESCO occupations in each family: an occupation listed in <code>config/role-family-members.csv</code>, otherwise the longest listed ISCO prefix of its code, otherwise Non-IT. A family that <em>refines</em> others has few or no ESCO occupations of its own: jobs reach it when the AI names it and x28 names a family it refines.</p>
        <div className="table-scroll"><table><thead><tr><th>Family</th><th>IT</th><th>ESCO occupations</th><th>Refines</th></tr></thead><tbody>
          {data.status.families.map(family => <tr key={family.id}><td>{family.label_en}</td><td>{family.is_it ? 'yes' : 'no'}</td><td>{number(family.occupations)}</td>
            <td>{family.refines.map(id => data.status.families.find(other => other.id === id)?.label_en ?? id).join(', ') || '—'}</td></tr>)}
        </tbody></table></div>
      </section>
      <X28Panel jobs={data.jobs} ingest={data.runs.find(run => run.kind === 'ingest' && run.source === 'x28' && run.status === 'ok')} />
      {data.jobs.jobs > 0 && <TagMappingPanel coverage={data.tags} run={data.runs.find(run => run.kind === 'map' && run.source === 'x28' && run.status === 'ok')} />}
      <section className="panel"><h2>Pipeline runs</h2>
        {data.runs.length ? <div className="table-scroll"><table><thead><tr><th>Kind</th><th>Source</th><th>Status</th><th>Started</th><th>Finished</th><th>Warnings</th></tr></thead><tbody>
          {data.runs.map(run => <tr key={run.id}><td>{run.kind}</td><td>{run.source}</td>
            <td>{run.abandoned ? 'abandoned' : run.status}{run.status === 'running' && !run.abandoned && progress(run.stats) ? ` · ${progress(run.stats)}` : ''}</td>
            <td>{when(run.started_at)}</td><td>{when(run.finished_at)}</td><td>{number(run.warnings.length)}</td></tr>)}
        </tbody></table></div> : <p>No pipeline runs yet.</p>}
      </section>
    </>}
  </Shell>;
}

type IngestStats = {
  records?: number; invalid?: number;
  jobs?: { loaded: number; new: number; updated: number; skipped_older: number };
  raw?: { new: number; unchanged: number };
  pii?: { texts_with_email: number; texts_with_phone: number };
};

function X28Panel({ jobs, ingest }: { jobs: JobSummary; ingest?: { input: string | null; finished_at: Date | null; stats: Record<string, unknown>; warnings: unknown[] } }) {
  if (!jobs.jobs) return <section className="panel"><h2>x28 test sample</h2><p>No x28 postings loaded yet. Run <code>npm run pipeline -- ingest x28 vendor-data/x28/&lt;file&gt;.json</code> with the web server stopped.</p></section>;
  const stats = (ingest?.stats ?? {}) as IngestStats;
  const share = (value: number) => `${Math.round((100 * value) / jobs.jobs)}%`;
  return <section className="panel"><h2>x28 test sample</h2>
    <p>Postings as loaded and cleaned (plan step 4), as of {jobs.as_of ?? '—'}. The sample is 200 junior-filtered and 157 general postings, so its shares say nothing about the real market.</p>
    <div className="metrics">
      {([['Jobs loaded', jobs.jobs, `${number(jobs.universe)} in the universe: not deleted, not a duplicate, IT`],
        ['Through agencies', jobs.via_agency.total, `${number(jobs.via_agency.x28_flag)} x28 flag · ${number(jobs.via_agency.agency_list)} agency list · ${number(jobs.via_agency.phrase)} client phrase`],
        ['Entry level', jobs.entry_level.yes, `${number(jobs.entry_level.no)} not entry level · ${number(jobs.entry_level.unknown)} unknown`],
        ['Open issues', jobs.open_issues, 'conflicts between x28, rules and AI'],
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
  </section>;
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
  return <section className="panel"><h2>x28 tag mapping</h2>
    <p>x28 tags turned into ESCO occupations and skills or our catalogue entries (plan step 5): reviewed rows from <code>config/x28-tag-map.csv</code> first,
      then exact and alias matches, then local candidates with the AI&apos;s choice. Occurrences count each tag once per job.</p>
    <div className="metrics">
      {([['Jobs with an occupation', coverage.jobs_with_occupation, `of ${number(coverage.jobs)} x28 jobs (${percent(coverage.jobs_with_occupation, coverage.jobs)})`],
        ['Jobs with x28 skills', coverage.jobs_with_x28_skills, `of ${number(coverage.jobs)} x28 jobs (${percent(coverage.jobs_with_x28_skills, coverage.jobs)})`],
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
  </section>;
}
