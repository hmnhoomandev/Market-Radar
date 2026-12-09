import Link from 'next/link';
import Shell from '../shell';
import { staffRole } from '../../lib/access';
import { database, databaseEnabled } from '../../lib/db';
import { one, type Query } from '../../lib/analytics';
import { number } from '../../lib/market';
import { recentRuns } from '../../lib/pipeline/runs';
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
  const data = role && databaseEnabled() ? await database().then(async db => ({ status: await taxonomyStatus(db), runs: await recentRuns(db, 15) })) : null;
  const counts = data?.status.counts;
  const esco = data?.status.versions.find(version => version.source === 'esco');
  const radar = data?.status.versions.find(version => version.source === 'radar');
  const escoRunning = data?.runs.some(run => run.kind === 'sync' && run.source === 'esco' && run.status === 'running' && !run.abandoned);

  return <Shell path="/quality"><div className="hero"><div><p className="eyebrow">MVP SKELETON · X28 TEST SAMPLE</p><h1>Data quality<span>.</span></h1>
    <p>Reference data, pipeline runs and checks behind the Market Radar MVP. Mapping coverage, exclusions, AI agreement and spot-check accuracy follow in the next steps.</p></div></div>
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
