import Link from 'next/link';
import { notFound } from 'next/navigation';
import Shell from '../shell';
import { loadDataset } from '../data';
import { one, url, type Query } from '../../lib/analytics';
import { cantons } from '../../lib/market';

export default async function PostingPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { rows, mode } = await loadDataset(query);
  if (one(query, 'dataset') === 'real' && mode !== 'real') notFound();
  const posting = rows.find(row => row.id === one(query, 'id'));
  if (!posting) notFound();
  const view = one(query, 'view');
  const back = ['/roles', '/skills', '/employers'].includes(view) ? view : '/roles';
  const attributes = [['Role', posting.role], ['Employer industry', posting.industry], ['Canton', posting.locations.map(canton => cantons[canton] ?? canton).join(', ')], ['Seniority', posting.seniority], ['Language', posting.language], ['Experience', posting.experience], ['Qualifications', posting.qualification], ['Opportunity type', posting.internship ? 'Internship' : 'Other or unspecified'], ['Recorded posting date', posting.date], ['Date basis', posting.indicators?.dateBasis], ['Work location as supplied', posting.indicators?.city], ['Employment type', posting.indicators?.employmentType], ['Workload (%)', posting.indicators?.workload], ['Language requirements', posting.indicators?.languageRequirements], ['Closed', posting.closed], ['Source', posting.source], ['Evidence reference', posting.evidence]];
  return <Shell path={back} mode={mode}><Link className="text-link" href={url(back, query, { id: undefined, view: undefined })}>← Back to results</Link>
    <div className="hero"><div><h1>{posting.title}<span>.</span></h1><p>{posting.employer}</p></div></div>
    <section className="panel"><h2>Posting evidence</h2><dl className="definition-grid">{attributes.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Unknown'}</dd></div>)}</dl></section>
    <section className="panel"><h2>Skills</h2><div className="group-grid">{posting.skills.map((skill, index) => <Link key={index} href={url('/skills', { dataset: mode, skill: skill.name, use: skill.use })}>{skill.name}<span>{skill.use}</span></Link>)}</div></section>
  </Shell>;
}
