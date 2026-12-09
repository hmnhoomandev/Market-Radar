import Link from 'next/link';
import { speechAvailable } from '../../lib/speech';
import { readCleanRun } from '../../lib/clean-records';
import { roleCatalog } from '../../lib/roles';
import { aiConfigured } from '../../lib/ai-extraction';
import { batchFields, readBatch } from '../../lib/batch';
import Shell from '../shell';
import StudioDemo from './demo';
import { login, logout, updateStudio } from './actions';
import { editorEnabled, localSignInEnabled, staffRole } from '../../lib/access';
import { databaseEnabled } from '../../lib/db';
import { importPreview, studioData, type Source } from '../../lib/records';
import { feedEnabled } from '../../lib/feeds';
import { extractionCapabilities, mediaConfigured } from '../../lib/extraction';
import { fields } from '../../lib/imports';
import { one, type Query } from '../../lib/analytics';

function SourceForm({ source }: { source?: Source }) {
  return <form action={updateStudio} className="source-form"><input type="hidden" name="action" value="source" /><input type="hidden" name="id" value={source?.id ?? ''} />
    <div className="field-grid">
      <label>Source name<input name="label" defaultValue={source?.label} maxLength={100} required /></label>
      <label>Dataset<select name="dataset" defaultValue={source?.dataset ?? 'demo'} disabled={!!source}><option value="demo">Demo</option><option value="real">Real</option></select></label>
      <label>Publication rights<select name="rights" defaultValue={source?.rights ?? 'private'}><option value="private">Review only</option><option value="approved">Approved for publication</option></select></label>
      <label>Intake mode<select name="mode" defaultValue={source?.mode ?? 'upload'}><option value="upload">File upload</option><option value="reference">URL reference</option><option value="feed" disabled={!feedEnabled()}>Authorised structured feed</option></select></label>
      <label>HTTPS reference<input type="url" name="url" defaultValue={source?.url ?? ''} /></label>
      <label>Update cadence<select name="cadence" defaultValue={source?.cadence ?? 'manual'}><option value="manual">Manual</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
    </div><div className="actions"><label><input type="checkbox" name="enabled" defaultChecked={source?.enabled ?? true} /> Enabled</label><label><input type="checkbox" name="aiAllowed" defaultChecked={source?.ai_allowed ?? false} /> External AI processing authorised</label><button>{source ? 'Update source' : 'Add source'}</button></div>
  </form>;
}

export default async function Studio({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const role = await staffRole();
  const access = role === 'editor';
  const error = one(query, 'error');
  const page = Math.max(1, Math.min(10000, Number.parseInt(one(query, 'page'), 10) || 1));
  const data = access && databaseEnabled() ? await studioData(page) : null;
  const batch = data && one(query, 'batch') ? await readBatch(one(query, 'batch')) : null;
  const familySettings = data ? await roleCatalog() : [];
  const run = data && one(query, 'run') ? await importPreview(one(query, 'run')) : null;
  const intakePageSize = 15;
  const intakePages = Math.max(1,Math.ceil((run?.run.input.length ?? 0) / intakePageSize));
  const intakePage = Math.min(intakePages,Math.max(1,Number.parseInt(one(query,'intakePage'),10) || 1));
  const clean = run?.run.status === 'staged' ? await readCleanRun(run.run.id).catch(() => null) : null;
  return <Shell path="/studio"><div className="hero"><div><p className="eyebrow">EDITOR WORKSPACE</p><h1>Data Studio<span>.</span></h1><p>Manage sources, review imports and publish corrections.</p></div></div>
    {error && <p className="notice" role="alert">{error === 'sign-in' ? 'Sign-in failed.' : error}</p>}
    {role === 'viewer' && <section className="panel"><h2>Viewer access</h2><p>Data Studio requires the editor role.</p><Link href="/?dataset=real" className="text-link">Open the staff dashboard</Link></section>}
    {!role && <section className="panel"><h2>Editor sign-in</h2>{editorEnabled() ? <form action={login} className="actions"><label>Staff email <input type="email" name="email" autoComplete="username" required={!localSignInEnabled()} /></label><label>Password <input type="password" name="password" required autoComplete="current-password" /></label><button>Sign in</button></form> : <p>Editor access is unconfigured on this deployment. The demo analytics are available to viewers.</p>}</section>}
    {!role && !editorEnabled() && <><div className="actions"><Link href="/studio/intake">Database 01 · Intake</Link><Link href="/studio/clean">Database 02 · Clean</Link></div><StudioDemo /></>}
    {access && !data && <section className="panel"><h2>Storage unavailable</h2><p>Configure PostgreSQL or enable the local development database.</p></section>}
    {data && <>
      <div className="actions studio-nav"><Link href="/studio/intake">Database 01 · Intake</Link><Link href="/studio/clean">Database 02 · Clean</Link><a href="#sources">Sources</a><a href="#import">Import</a><a href="#review">Review queue</a><a href="#batch-edits">Batch edits</a><a href="#role-families">Role families</a><a href="#history">Import history</a><Link href="/?dataset=real">Real dataset</Link><form action={logout}><button>Sign out</button></form></div>
      <section className="panel" id="sources"><h2>Source catalogue</h2>
        <details><summary>Add a source</summary><SourceForm /></details>
        {data.sources.map(source => <details key={source.id}><summary>{source.label} · {source.dataset} · {source.enabled ? 'Enabled' : 'Disabled'} · {data.runs.find(run => run.source_id === source.id)?.status ?? 'No imports'}</summary><SourceForm source={source} />{source.mode === 'feed' && source.enabled && feedEnabled() && <form action={updateStudio}><input type="hidden" name="id" value={source.id} /><button name="action" value="refresh">Refresh feed for review</button></form>}</details>)}
      </section>
      <section className="panel" id="import"><h2>Import wizard</h2><p>Structured data is parsed locally. {extractionCapabilities().join(' · ')}. {aiConfigured() ? 'External AI extraction is configured for authorised sources.' : 'External AI extraction is unconfigured.'}</p>
        <form action={updateStudio}><input type="hidden" name="action" value="upload" />
          <div className="field-grid source-form"><label>Source<select name="source" required defaultValue=""><option value="" disabled>Select an enabled source</option>{data.sources.filter(source => source.enabled).map(source => <option value={source.id} key={source.id}>{source.label} ({source.dataset})</option>)}</select></label>
          <label>File (up to 32 MB)<input type="file" name="file" /></label>
          <label>Or paste text<textarea name="paste" placeholder="Title: Financial Controller" rows={3} /></label></div><button>Preview import</button>
        </form>
      </section>
      {run && <section className="panel"><h2>{run.run.filename}</h2><p>{run.source.label} · {run.run.status} · {run.rows.length} input rows</p>
        {run.run.asset_key && <a className="text-link" href={'/studio/asset?id=' + run.run.id}>Download private original</a>}{run.run.extracted_text && <details><summary>Extracted text</summary><pre className="extracted">{run.run.extracted_text}</pre></details>}
        {['Intake saved','Import failed','Extraction failed'].includes(run.run.status) && <form className="actions" action={updateStudio}>
          <input name="id" type="hidden" value={run.run.id} />
          <button name="action" value="retry-intake">Retry from private original</button>
        </form>}
        {run.run.status === 'asset only' && mediaConfigured(run.run.filename.toLowerCase().split('.').at(-1) ?? '') && <form className="actions" action={updateStudio}>
          <input name="id" type="hidden" value={run.run.id} />
          <button name="action" value="transcribe-intake">Transcribe locally</button>
        </form>}
        {run.run.status === 'asset only' && run.source.ai_allowed && speechAvailable(run.run.filename.toLowerCase().split('.').at(-1) ?? '') && <form className="actions" action={updateStudio}>
          <input name="id" type="hidden" value={run.run.id} />
          <label><input type="checkbox" name="approved" value="yes" required /> This file is cleared for external transcription</label>
          <button name="action" value="transcribe-approved">Transcribe approved media</button>
        </form>}
        {['asset only','Extraction failed','No readable text','extracted for review'].includes(run.run.status) && <details>
          <summary>Add or correct a transcript</summary><form className="source-form" action={updateStudio}>
            <input type="hidden" name="id" value={run.run.id} />
            <label>Readable text <textarea name="text" rows={6} maxLength={256000} required defaultValue={run.run.extracted_text ?? ''} /></label>
            <div className="actions"><button name="action" value="intake-text">Save text for review</button></div>
          </form>
        </details>}
        {run.run.status === 'mapping' && run.run.input.length > 0 && <details open={intakePage > 1}>
          <summary>View and correct intake rows</summary><div className="group-grid">
            {run.run.input.slice((intakePage - 1) * intakePageSize,intakePage * intakePageSize).map(row => <details key={row.reference}><summary>{row.reference}</summary>
              <form action={updateStudio} className="source-form">
                <input type="hidden" name="id" value={run.run.id} /><input type="hidden" name="reference" value={row.reference} />
                <div className="field-grid">{Object.entries(row.cells).filter(([,value]) => value.length <= 50_000).map(([key,value]) => <label key={key}>{key}<textarea name={'cell:' + key} defaultValue={value} rows={value.length > 100 ? 4 : 1} /></label>)}</div>
                <div className="actions"><button name="action" value="intake-row">Save intake correction</button></div>
              </form>
              {aiConfigured() && run.source.ai_allowed && row.cells.description && <form className="actions" action={updateStudio}>
                <input type="hidden" name="id" value={run.run.id} /><input type="hidden" name="reference" value={row.reference} />
                <button name="action" value="enrich-row">Extract skills from approved text with AI</button>
              </form>}
            </details>)}
          </div>
          <nav className="actions" aria-label="Intake row pages">
            {intakePage > 1 && <Link href={`/studio?run=${run.run.id}&intakePage=${intakePage - 1}`}>Previous intake rows</Link>}
            <span>Page {intakePage} of {intakePages}</span>
            {intakePage < intakePages && <Link href={`/studio?run=${run.run.id}&intakePage=${intakePage + 1}`}>Next intake rows</Link>}
          </nav>
        </details>}
        {run.run.status === 'extracted for review' && aiConfigured() && run.source.ai_allowed && run.run.extracted_text && <form action={updateStudio} className="actions"><input name="id" type="hidden" value={run.run.id} /><button name="action" value="extract-ai">Send approved text for AI extraction</button></form>}
        {clean && clean.count > 0 && <details open><summary>Clean data · {clean.count} validated rows · {clean.distinct} distinct postings</summary>
          <a className="text-link" href={'/studio/asset?format=clean&id=' + run.run.id}>Download distinct clean candidates</a>
          <p>Stored in the separate clean database. Review and publication remain in the review queue.</p>
          <div className="table-scroll"><table><thead><tr><th>Source reference</th><th>Occupation</th><th>Employer</th><th>Date</th><th>Skills with evidence</th></tr></thead><tbody>
            {clean.candidates.map(({reference,candidate}) => <tr key={reference}><td>{reference}</td><td>{candidate.role}</td><td>{candidate.employer}</td><td>{candidate.date}</td><td>{candidate.skills.map(skill => `${skill.name} (${skill.use})`).join(', ') || 'Unknown'}</td></tr>)}
          </tbody></table></div>
        </details>}
        {run.run.status === 'mapping' && <form action={updateStudio} className="source-form"><input type="hidden" name="action" value="mapping" /><input type="hidden" name="id" value={run.run.id} />
          <div className="field-grid">{fields.map(field => <label key={field}>{field}<select name={field} defaultValue={run.run.mapping[field] ?? ''}><option value="">Unmapped</option>{run.headers.map(header => <option key={header}>{header}</option>)}</select></label>)}</div>
          <div className="actions"><label><input type="checkbox" name="template" /> Save source template</label><button>Update dry run</button></div>
        </form>}
        {!!run.rows.length && <>
          <p>{Object.entries(run.rows.reduce<Record<string, number>>((counts, row) => ({ ...counts, [row.state]: (counts[row.state] ?? 0) + 1 }), {})).map(([state, count]) => `${count} ${state.toLowerCase()}`).join(' · ')}</p>
          <div className="table-scroll"><table><thead><tr><th>Reference</th><th>Title</th><th>Employer</th><th>Assessment</th></tr></thead><tbody>{run.rows.slice(0, 50).map(row => <tr key={row.reference}><td>{row.reference}</td><td>{row.posting?.title}</td><td>{row.posting?.employer}</td><td>{row.error ?? row.state}</td></tr>)}</tbody></table></div>
          {run.rows.some(row => row.error) && <a className="text-link" href={'/studio/asset?format=errors&id=' + run.run.id}>Download validation errors</a>}
          {run.run.status === 'mapping' && run.rows.some(row => row.posting) && <form action={updateStudio} className="actions"><input type="hidden" name="id" value={run.run.id} /><button name="action" value="stage">Send valid rows for review</button></form>}
        </>}
      </section>}
      <section className="panel" id="review"><h2>Review queue</h2><p>Edits create a review revision. Publish explicitly to update the dashboards.</p>
        {!data.postings.length && <p>No records have been staged.</p>}
        <div className="table-scroll"><table><thead><tr><th>Posting</th><th>Industry</th><th>Status</th><th>Review</th></tr></thead><tbody>{data.postings.map(row => {
          const record = { ...row.imported, ...row.correction };
          return <tr key={row.dataset + row.id}><th scope="row">{record.title}<small>{record.employer}</small></th><td>{record.industry}</td><td>{row.status}<small>{row.dataset}</small></td><td><details><summary>Open</summary>
            <form action={updateStudio} className="source-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="dataset" value={row.dataset} />
              <div className="field-grid">{(['title','role','industry','experience','qualification'] as const).map(field => <label key={field}>{field}<input name={field} defaultValue={record[field] ?? ''} /></label>)}</div>
              <small>Imported title {row.imported.title} · {record.source} · {record.evidence}</small><div className="actions"><button name="action" value="edit">Save correction</button>{row.status === 'archived' ? <button name="action" value="restore">Restore for review</button> : <><button name="action" value="publish">Publish saved record</button><button name="action" value="archive">Archive</button></>}</div>
            </form></details></td></tr>;
        })}</tbody></table></div>
        {data.count > 100 && <div className="actions">{page > 1 && <Link href={`/studio?page=${page - 1}#review`}>Previous</Link>}<span>Page {page} of {Math.ceil(data.count / 100)}</span>{page < Math.ceil(data.count / 100) && <Link href={`/studio?page=${page + 1}#review`}>Next</Link>}</div>}
      </section>
      <section className="panel" id="batch-edits">
        <h2>Batch corrections</h2>
        <p>Preview changes for one source. Applied corrections go to the review queue before publication.</p>
        <form action={updateStudio} className="source-form">
          <div className="field-grid">
            <label>Batch source<select name="source" required defaultValue=""><option value="" disabled>Choose source</option>{data.sources.map(item => <option value={item.id} key={item.id}>{item.label} ({item.dataset})</option>)}</select></label>
            <label>Limit to exact role<input name="role" /></label>
            <label>Field<select name="field">{batchFields.map(field => <option key={field}>{field}</option>)}</select></label>
            <label>Replacement value<input name="value" maxLength={100} required /></label>
          </div>
          <div className="actions"><button name="action" value="batch-preview">Preview batch</button></div>
        </form>
        {batch && <>
          <h3>{batch.records.length} corrections · {batch.dataset}</h3>
          <div className="table-scroll"><table><thead><tr><th>Posting</th><th>Current {batch.field}</th><th>Proposed value</th></tr></thead>
            <tbody>{batch.records.map(row => <tr key={row.id}><th scope="row">{row.correction.title ?? row.imported.title}</th><td>{row.correction[batch.field] ?? row.imported[batch.field]}</td><td>{batch.value}</td></tr>)}</tbody>
          </table></div>
          {batch.state === 'preview' ? <form action={updateStudio} className="actions"><input type="hidden" name="id" value={batch.id} /><button name="action" value="batch-apply">Save corrections for review</button></form> : <p role="status">Corrections saved for review.</p>}
        </>}
      </section>
      <section className="panel" id="role-families">
        <h2>Tracked role families</h2>
        <p>Control the tracked-role total and the target list. Other occupations stay discoverable through skills.</p>
        <form action={updateStudio} className="actions"><label>Role family <input name="name" maxLength={100} required /></label><input type="hidden" name="enabled" value="yes" /><button name="action" value="role-family">Add role family</button></form>
        <div className="group-grid">{familySettings.map(family => <form action={updateStudio} className="actions" key={family.name}>
          <input type="hidden" name="name" value={family.name} />{!family.enabled && <input type="hidden" name="enabled" value="yes" />}
          <span>{family.name}</span><button name="action" value="role-family">{family.enabled ? 'Disable' : 'Enable'}</button>
        </form>)}</div>
      </section>
      <section className="panel" id="history"><h2>Import history and document library</h2>{!data.runs.length && <p>No files have been imported.</p>}<div className="group-grid">{data.runs.map(item => <Link key={item.id} href={'/studio?run=' + item.id}><strong>{item.filename}</strong><span>{item.status} · {new Date(item.created_at).toISOString().slice(0, 10)}</span></Link>)}</div></section>
    </>}
  </Shell>;
}
