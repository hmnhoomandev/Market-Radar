import Link from 'next/link';
import Shell from '../shell';
import { login, updateStudio } from './actions';
import { editorEnabled, isEditor } from '../../lib/access';
import { databaseEnabled } from '../../lib/db';
import { importPreview, studioData, type Source } from '../../lib/records';
import { feedEnabled } from '../../lib/feeds';
import { extractionCapabilities } from '../../lib/extraction';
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
    </div><div className="actions"><label><input type="checkbox" name="enabled" defaultChecked={source?.enabled ?? true} /> Enabled</label><button>{source ? 'Update source' : 'Add source'}</button></div>
  </form>;
}

export default async function Studio({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const access = await isEditor();
  const error = one(query, 'error');
  const page = Math.max(1, Math.min(10000, Number.parseInt(one(query, 'page'), 10) || 1));
  const data = access && databaseEnabled() ? await studioData(page) : null;
  const run = data && one(query, 'run') ? await importPreview(one(query, 'run')) : null;
  return <Shell path="/studio"><div className="hero"><div><p className="eyebrow">EDITOR WORKSPACE</p><h1>Data Studio<span>.</span></h1><p>Manage sources, review imports and publish corrections.</p></div></div>
    {error && <p className="notice" role="alert">{error === 'sign-in' ? 'Sign-in failed.' : error}</p>}
    {!access && <section className="panel"><h2>Editor sign-in</h2>{editorEnabled() ? <form action={login} className="actions"><label>Editor password <input type="password" name="password" required autoComplete="current-password" /></label><button>Sign in</button></form> : <p>Editor access is unconfigured on this deployment. The demo analytics are available to viewers.</p>}</section>}
    {access && !data && <section className="panel"><h2>Storage unavailable</h2><p>Configure PostgreSQL or enable the local development database.</p></section>}
    {data && <>
      <div className="actions studio-nav"><a href="#sources">Sources</a><a href="#import">Import</a><a href="#review">Review queue</a><a href="#history">Import history</a><Link href="/?dataset=real">Real dataset</Link></div>
      <section className="panel" id="sources"><h2>Source catalogue</h2>
        <details><summary>Add a source</summary><SourceForm /></details>
        {data.sources.map(source => <details key={source.id}><summary>{source.label} · {source.dataset} · {source.enabled ? 'Enabled' : 'Disabled'} · {data.runs.find(run => run.source_id === source.id)?.status ?? 'No imports'}</summary><SourceForm source={source} />{source.mode === 'feed' && source.enabled && feedEnabled() && <form action={updateStudio}><input type="hidden" name="id" value={source.id} /><button name="action" value="refresh">Refresh feed for review</button></form>}</details>)}
      </section>
      <section className="panel" id="import"><h2>Import wizard</h2><p>Structured data is parsed locally. {extractionCapabilities().join(' · ')}. External AI extraction is unavailable.</p>
        <form action={updateStudio}><input type="hidden" name="action" value="upload" />
          <div className="field-grid source-form"><label>Source<select name="source" required defaultValue=""><option value="" disabled>Select an enabled source</option>{data.sources.filter(source => source.enabled).map(source => <option value={source.id} key={source.id}>{source.label} ({source.dataset})</option>)}</select></label>
          <label>File<input type="file" name="file" accept=".csv,.tsv,.xlsx,.json,.jsonl,.pdf,.docx,.txt,.png,.jpg,.jpeg,.webp" /></label>
          <label>Or paste text<textarea name="paste" placeholder="Title: Financial Controller" rows={3} /></label></div><button>Preview import</button>
        </form>
      </section>
      {run && <section className="panel"><h2>{run.run.filename}</h2><p>{run.source.label} · {run.run.status} · {run.rows.length} input rows</p>
        {run.run.asset_key && <a className="text-link" href={'/studio/asset?id=' + run.run.id}>Download private original</a>}{run.run.extracted_text && <details><summary>Extracted text</summary><pre className="extracted">{run.run.extracted_text}</pre></details>}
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
      <section className="panel" id="history"><h2>Import history and document library</h2>{!data.runs.length && <p>No files have been imported.</p>}<div className="group-grid">{data.runs.map(item => <Link key={item.id} href={'/studio?run=' + item.id}><strong>{item.filename}</strong><span>{item.status} · {new Date(item.created_at).toISOString().slice(0, 10)}</span></Link>)}</div></section>
    </>}
  </Shell>;
}
