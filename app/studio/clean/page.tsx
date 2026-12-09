import Link from 'next/link';
import Shell from '../../shell';
import { isEditor } from '../../../lib/access';
import { cleanDataset } from '../../../lib/clean-records';
import { demo, type Posting } from '../../../lib/market';

export default async function Clean({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const editor = await isEditor();
  const rows = editor ? await cleanDataset('real') : demo.map(candidate => ({candidate,references: [candidate.evidence ?? 'Synthetic']}));
  const pages = Math.max(1,Math.ceil(rows.length / 25));
  const page = Math.min(pages,Math.max(1,Number.parseInt((await searchParams).page ?? '',10) || 1));
  const item = (posting: Posting) => posting.locations.join(', ') || 'Unknown';
  return <Shell path="/studio" mode={editor ? 'real' : 'demo'}><div className="hero"><div><p className="eyebrow">DATABASE 02</p><h1>Clean data<span>.</span></h1><p>{editor ? 'Private supplier candidates awaiting publication approval.' : 'Read-only preview with bundled synthetic data.'}</p></div></div>
    <section className="panel"><h2>{rows.length.toLocaleString('en-CH')} distinct postings</h2>
      <div className="actions"><Link href="/studio/intake">Source intake</Link><Link href={'/analysis' + (editor ? '?data=review' : '')}>Analyse these records</Link>{!editor && <Link href="/studio">Sign in to view private records</Link>}</div>
      <div className="table-scroll"><table><thead><tr><th>Occupation</th><th>Employer</th><th>Canton</th><th>Source</th><th>Skills</th><th>Reference</th></tr></thead><tbody>{rows.slice((page-1)*25,page*25).map(({candidate,references}) => <tr key={candidate.id}><th scope="row">{candidate.role}</th><td>{candidate.employer}</td><td>{item(candidate)}</td><td>{candidate.source}</td><td>{candidate.skills.map(skill=>skill.name).join(', ') || 'Unknown'}</td><td>{references[0]}</td></tr>)}</tbody></table></div>
      <nav className="actions" aria-label="Clean data pages">{page>1 && <Link href={'?page='+(page-1)}>Previous</Link>}<span>Page {page} of {pages}</span>{page<pages && <Link href={'?page='+(page+1)}>Next</Link>}</nav>
    </section></Shell>;
}
