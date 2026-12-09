import Link from 'next/link';
import Shell from '../shell';
import { distinct, one, url, type Query } from '../../lib/analytics';
import { reportParameters, savedReports } from '../../lib/reports';
import { updateReport } from './actions';
import { dimensions, drillGroup } from '../../lib/bi';
import { cantons, number } from '../../lib/market';
import Trend from './trend';
import { analysisModel } from './model';

export default async function Analysis({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { staff, editor, dataset, privateReview, axes, all, rows, groups } = await analysisModel(query);
  const view = one(query,'view') || 'bars';
  const chart = groups.slice(0,15);
  const vertical = distinct(groups.map(group=>group.labels[0])).slice(0,12);
  const horizontal = distinct(groups.map(group=>group.labels.slice(1).join(' / '))).slice(0,10);
  const indexed = new Map(groups.map(group=>[JSON.stringify([group.labels[0],group.labels.slice(1).join(' / ')]),group.count]));
  const max = groups[0]?.count || 1;
  const pageCount = Math.max(1,Math.ceil(groups.length / 30));
  const page = Math.min(pageCount,Math.max(1,Number.parseInt(one(query,'page'),10) || 1));
  const reports = staff ? await savedReports(staff.id) : [];
  const selected = groups.find(group => JSON.stringify(group.labels) === one(query,'group'));
  const matches = selected ? drillGroup(rows,axes,selected.labels) : [];
  const parameters = new URLSearchParams(Object.entries(reportParameters({...query,data:dataset})).map(([key,value])=>[key,String(value)])).toString();
  const groupLink = (labels: string[]) => url('/analysis',query,{group:JSON.stringify(labels)}) + '#matching-source-rows';
  const caption = axes.map(axis=>dimensions[axis]).join(' × ');
  const presets = [
    ['Roles by canton', {x:'role',y:'canton',view:'heatmap'}],
    ['Skills across industries', {x:'skill',y:'industry',view:'bars'}],
    ['Skills for graduate pathways', {x:'skill',y:'role',seniority:'Junior',view:'bars'}],
    ['Monthly activity by source', {x:'month',y:'source',view:'trend'}],
  ] as const;
  return <Shell path="/analysis" mode={dataset === 'demo' ? 'demo' : 'real'}>
    <div className="hero"><div><p className="eyebrow">MARKET INTELLIGENCE</p><h1>Analysis builder<span>.</span></h1><p>Compare up to three dimensions across Swiss job postings.</p></div></div>
    <p className="notice">{privateReview ? 'Private review data. Counts are provisional. These rows are available only in the private review workspace.' : dataset === 'published' ? 'Approved published records available to signed-in staff.' : 'Synthetic dataset. Figures illustrate the workflow.'}</p>
    <nav className="actions analysis-presets" aria-label="Suggested analyses">{presets.map(([label,preset])=><Link key={label} href={url('/analysis',{data:dataset},preset)}>{label}</Link>)}</nav>
    <section className="panel"><h2>Build a comparison</h2><form action="/analysis" className="source-form"><div className="field-grid">
      {staff && <label>Dataset<select name="data" defaultValue={dataset}><option value="demo">Synthetic</option><option value="published">Published staff data</option>{editor && <option value="review">Private clean data</option>}</select></label>}
      {['x','y','z'].map((key,i)=><label key={key}>{['Primary dimension','Compare by','Break down by'][i]}<select name={key} defaultValue={axes[i] ?? ''}><option value="">None</option>{Object.entries(dimensions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}
      <label>Visual<select name="view" defaultValue={view}><option value="bars">Bar chart</option><option value="heatmap">Heat map</option><option value="trend">Monthly line chart</option><option value="table">Table only</option></select></label>
      <label>Canton<select name="canton" defaultValue={one(query,'canton')}><option value="">All cantons</option>{Object.entries(cantons).map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label>
      {(['role','skill','industry','language','seniority','source'] as const).map(key=><label key={key}>{dimensions[key]} filter<select name={key} defaultValue={one(query,key)}><option value="">All</option>{distinct(key==='skill' ? all.flatMap(row=>row.skills.map(skill=>skill.name)) : all.map(row=>row[key])).map(item=><option key={item}>{item}</option>)}</select></label>)}
      <label>From<input type="date" name="from" defaultValue={one(query,'from')} /></label>
      <label>Through<input type="date" name="to" defaultValue={one(query,'to')} /></label>
    </div><div className="actions"><button>Apply comparison</button><Link href={url('/analysis',{data:dataset})}>Reset</Link></div></form></section>
    <div className="dashboard-grid"><section className="panel"><h2>{number(rows.length)} distinct postings</h2><p>{number(groups.length)} groups · {caption}</p></section>
    <section className="panel"><h2>Highest observed group</h2><p>{groups[0] ? `${groups[0].labels.join(' · ')} · ${number(groups[0].count)} postings` : 'No records match these filters.'}</p><p>A posting may appear under multiple skills or cantons. Group counts can overlap.</p></section></div>
    {view === 'bars' && chart.length>0 && <section className="panel"><h2>Top {chart.length} groups</h2><div className="analysis-bars">{chart.map(group=><div key={JSON.stringify(group.labels)}><Link className="text-link" href={groupLink(group.labels)}>{group.labels.join(' · ')}</Link><meter min={0} max={max} value={group.count} aria-label={group.labels.join(' · ')} /><strong>{number(group.count)}</strong></div>)}</div></section>}
    {view === 'trend' && <Trend rows={rows} axes={axes} />}
    {view === 'heatmap' && <section className="panel"><h2>Heat map</h2>{axes.length>1 && groups.length ? <><p>First {vertical.length} rows and {horizontal.length} columns alphabetically. All groups are available below and in CSV.</p><div className="table-scroll"><table className="analysis-heat"><thead><tr><th>{dimensions[axes[0]]}</th>{horizontal.map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{vertical.map(label=><tr key={label}><th scope="row">{label}</th>{horizontal.map(col=>{const count=indexed.get(JSON.stringify([label,col])) ?? 0;return <td key={col} style={{background:`rgba(165,36,66,${count/max*0.24})`}}>{number(count)}</td>})}</tr>)}</tbody></table></div></> : <p>Select at least two dimensions and a filter with matching data.</p>}</section>}
    <section className="panel"><div className="panel-heading"><h2>Results</h2><a className="text-link" href={url('/analysis/export',query,{data:dataset})}>Download CSV</a></div>
      {groups.length ? <><div className="table-scroll"><table><thead><tr>{axes.map(axis=><th key={axis}>{dimensions[axis]}</th>)}<th>Distinct postings</th></tr></thead><tbody>{groups.slice((page-1)*30,page*30).map(group=><tr key={JSON.stringify(group.labels)}>{group.labels.map((label,i)=><td key={axes[i]}>{label}</td>)}<td><Link className="text-link" href={groupLink(group.labels)}>{number(group.count)}</Link></td></tr>)}</tbody></table></div><nav className="actions" aria-label="Result pages">{page>1 && <Link href={url('/analysis',query,{page:String(page-1)})}>Previous</Link>}<span>Page {page} of {pageCount}</span>{page<pageCount && <Link href={url('/analysis',query,{page:String(page+1)})}>Next</Link>}</nav></> : <p>Try broadening your filters.</p>}
    </section>
    {selected && <section className="panel" id="matching-source-rows"><h2>Postings behind this group</h2>
      <p>{selected.labels.join(' · ')} · Showing {Math.min(matches.length,50)} of {matches.length}</p>
      <div className="table-scroll"><table><thead><tr><th>Posting</th><th>Employer</th><th>Source</th><th>Recorded date</th><th>Evidence</th></tr></thead>
        <tbody>{matches.slice(0,50).map(row=><tr key={row.id}><th scope="row">{row.title}</th><td>{row.employer}</td><td>{row.source}</td><td>{row.date}</td><td>{row.evidence || 'Unknown'}</td></tr>)}</tbody>
      </table></div>
    </section>}
    {staff && <section className="panel" id="saved-analyses"><h2>Saved analyses</h2>
      <form className="actions" action={updateReport}><input type="hidden" name="parameters" value={parameters} />
        <label>Report name <input name="title" required maxLength={80} /></label><button>Save current analysis</button>
      </form>
      <div className="group-grid">{reports.map(report=><div key={report.id} className="actions">
        <Link href={url('/analysis',report.parameters)}>{report.title}</Link>
        <form action={updateReport}><input type="hidden" name="id" value={report.id} /><button name="action" value="delete" aria-label={'Remove ' + report.title}>Remove</button></form>
      </div>)}</div>
    </section>}
  </Shell>;
}
