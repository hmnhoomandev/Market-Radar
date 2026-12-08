import Shell from '../shell';
import { isEditor } from '../../lib/access';
import { databaseEnabled } from '../../lib/db';
import { editorialRows, type EditorialRow } from '../../lib/editorial';
import { one, type Query } from '../../lib/analytics';
import { changeEditorial } from './actions';

function EditorialForm({ row }: { row?: EditorialRow }) {
  const draft = row?.draft;
  return <form action={changeEditorial} className="source-form"><input type="hidden" name="id" value={row?.id ?? ''} />
    <div className="field-grid"><label>Record type<select name="category" defaultValue={row?.category ?? 'regulation'}><option value="regulation">Regulatory update</option><option value="statistic">Population statistic</option></select></label>
    <label>Title<input name="title" defaultValue={draft?.title} required /></label>
    <label>Geography or jurisdiction<input name="geography" defaultValue={draft?.geography} required /></label>
    <label>Reference period or effective date<input name="period" defaultValue={draft?.period} required /></label>
    <label>Official reference<input type="url" name="reference" defaultValue={draft?.reference} required /></label>
    <label>Plain-language explanation or impact<textarea name="explanation" defaultValue={draft?.explanation} required /></label>
    <label>Population definition<input name="population" defaultValue={draft?.population} /></label>
    <label>Statistic unit<input name="unit" placeholder="people" defaultValue={draft?.unit} /></label>
    <label>Statistic value<input type="number" min="0" step="any" name="value" defaultValue={draft?.value === 'Suppressed' ? '' : draft?.value} /></label></div>
    <div className="actions"><label><input type="checkbox" name="disclosure" /> Disclosure reviewed for population statistic</label><button name="action" value="save">Save for review</button></div>
  </form>;
}

export default async function Policy({ searchParams }: { searchParams: Promise<Query> }) {
  const editor = await isEditor() && databaseEnabled();
  const rows = await editorialRows(editor);
  const error = one(await searchParams, 'error');
  return <Shell path="/policy"><div className="hero"><div><h1>People &amp; policy<span>.</span></h1><p>Official population statistics and regulatory updates for Powercoders.</p></div></div>
    {error && <div className="notice" role="alert">Check the required fields, official source and disclosure review.</div>}
    {(['statistic','regulation'] as const).map(category => {
      const published = rows.filter(row => row.category === category && row.published);
      return <section className="panel" key={category}><h2>{category === 'statistic' ? 'Population statistics' : 'Regulatory updates'}</h2>
        {published.length ? published.map(row => {
          const value = row.published!;
          return <article className="editorial-card" key={row.id}><h3>{value.title}</h3><p>{value.geography} · {value.period}</p>{category === 'statistic' && <p><strong>{value.value} {value.unit}</strong> · {value.population}</p>}<p>{value.explanation}</p><a className="text-link" href={value.reference} rel="noreferrer">Official reference</a></article>;
        }) : <p>No verified {category === 'statistic' ? 'population statistics' : 'regulatory updates'} have been published.</p>}
      </section>;
    })}
    {editor && <section className="panel"><h2>Editorial review</h2><form action={changeEditorial} className="actions"><button name="action" value="starters">Add SEM reference drafts</button></form><details><summary>Add a record</summary><EditorialForm /></details>{rows.map(row => <details key={row.id}><summary>{row.draft.title} · {row.status}</summary><EditorialForm row={row} /><form action={changeEditorial} className="actions"><input type="hidden" name="id" value={row.id} />{row.status === 'review' && <button name="action" value="publish">Publish reviewed record</button>}{row.status !== 'archived' && <button name="action" value="archive">Archive</button>}</form></details>)}</section>}
  </Shell>;
}
