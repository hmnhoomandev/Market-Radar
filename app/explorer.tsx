import Link from 'next/link';
import { roleCatalog } from '../lib/roles';
import { distinct, filterPostings, groups, many, one, reportingDate, url, type Query } from '../lib/analytics';
import { cantons, number, type Posting } from '../lib/market';

export function Filters({ path, query, rows }: { path: string; query: Query; rows: Posting[] }) {
  const fields: { key: string; label: string; options: [string, string][] }[] = [
    { key: 'canton', label: 'Canton', options: [...Object.entries(cantons).filter(([code]) => rows.some(row => row.locations.includes(code))), ['Unknown', 'Unknown']] },
    ...(['role', 'industry', 'seniority', 'language', 'source'] as const).map(key => ({ key, label: key === 'industry' ? 'Employer industry' : key[0].toUpperCase() + key.slice(1), options: distinct(rows.map(row => row[key])).map(value => [value, value] as [string, string]) })),
    { key: 'use', label: 'Skill evidence', options: ['Required', 'Preferred', 'Used', 'Mentioned'].map(value => [value, value]) },
    { key: 'internship', label: 'Early career', options: [['yes', 'Internship']] },
  ];
  return <details className="panel filters" open><summary>Filter postings</summary>
    <form action={path}>
      {['dataset', 'employer'].map(key => one(query, key) && <input key={key} type="hidden" name={key} value={one(query, key)} />)}
      <div className="field-grid">
        <label>From<input type="date" name="from" defaultValue={reportingDate(query, 'from')} /></label>
        <label>Through<input type="date" name="to" defaultValue={reportingDate(query, 'to')} /></label>
        <label>{path === '/' ? 'Active card snapshot date' : 'Active on (overrides period)'}<input type="date" name="active" defaultValue={reportingDate(query, 'active')} /></label>
        {fields.map(({ key, label, options }) => <label key={key}>{label}<select name={key} defaultValue={one(query,key)}><option value="">Any</option>{options.map(([value, title]) => <option value={value} key={value}>{title}</option>)}</select></label>)}
      </div>
      <fieldset><legend>Skills</legend><div className="checks">{distinct(rows.flatMap(row => row.skills.map(skill => skill.name))).map(skill => <label key={skill}><input name="skill" type="checkbox" value={skill} defaultChecked={many(query, 'skill').includes(skill)} /> {skill}</label>)}</div></fieldset>
      <div className="actions"><label>Skill matching <select name="match" defaultValue={one(query, 'match')}><option value="any">Any skill</option><option value="all">All skills</option></select></label><button>Apply filters</button><Link href={url(path, { dataset: query.dataset })}>Reset filters</Link></div>
    </form>
  </details>;
}

export function ResultsTable({ rows, query }: { rows: Posting[]; query: Query }) {
  const pageSize = 25;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(pages, Math.max(1, Number.parseInt(one(query, 'page'), 10) || 1));
  const path = one(query, 'view') || '/roles';
  return <section className="panel"><div className="panel-heading"><div><h2>Matching postings</h2><p>{number(rows.length)} distinct postings {reportingDate(query, 'active') ? `active on ${reportingDate(query, 'active')}` : 'first posted in the selected period'}</p></div><a className="text-link" href={url('/export', query)}>Export CSV</a></div>
    {rows.length ? <><div className="table-scroll"><table><thead><tr><th>Posting</th><th>Industry</th><th>Seniority</th><th>Language</th><th>Canton</th><th>First posted</th></tr></thead><tbody>
      {rows.slice((page - 1) * pageSize, page * pageSize).map(row => <tr key={row.id}><th scope="row"><Link href={url('/posting', query, { id: row.id })}>{row.title}</Link><small>{row.employer}</small></th><td>{row.industry}</td><td>{row.seniority}{row.internship && <small>Internship</small>}</td><td>{row.language}</td><td>{row.locations.join(', ') || 'Unknown'}</td><td>{row.date}</td></tr>)}
    </tbody></table></div><div className="actions">{page > 1 && <Link href={url(path, query, { page: String(page - 1) })}>Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link href={url(path, query, { page: String(page + 1) })}>Next</Link>}</div></> : <p>There are no published postings matching these filters.</p>}
  </section>;
}

export async function Explorer({ path, query, rows }: { path: '/roles' | '/skills' | '/employers'; query: Query; rows: Posting[] }) {
  const results = filterPostings(rows, query);
  const isRole = path === '/roles';
  const tracked = isRole ? (await roleCatalog()).filter(family => family.enabled).length : 0;
  const isSkill = path === '/skills';
  const title = isRole ? 'Role explorer' : isSkill ? 'Skill explorer' : 'Employers';
  const groupKey = isRole ? 'role' : isSkill ? 'skill' : 'employer';
  const selected = isSkill ? many(query, 'skill').join(', ') : one(query, groupKey);
  const groupResults = groups(results, row => isSkill ? row.skills.filter(skill => !one(query, 'use') || one(query, 'use') === skill.use).map(skill => skill.name) : [isRole ? row.role : row.employer]);
  const detailKey = isSkill ? 'role' : 'skill';
  const description = isRole ? 'Follow target roles and examine the skills requested.' : isSkill ? 'Follow skills into occupations across Swiss industries.' : 'Explore organisations with observed hiring demand.';
  const details = groups(results, row => isSkill ? [row.role] : row.skills.map(skill => skill.name));
  return <>
    <div className="hero"><div><p className="eyebrow">OBSERVED ONLINE DEMAND</p><h1>{title}<span>.</span></h1><p>{description}</p></div></div>
    <Filters key={url(path, query)} path={path} rows={rows} query={query} />
    <section className="panel"><h2>{selected || title}</h2><p>Count of distinct postings per {selected ? detailKey : groupKey}. Groups can overlap.</p>
      {isRole && !selected && <p>{tracked} target families plus cross-industry roles.</p>}
      <div className="group-grid">{(selected ? details : groupResults).map(([name, count]) => <Link key={name} href={url(selected ? (isSkill ? '/roles' : '/skills') : path, query, { [selected ? detailKey : groupKey]: name, page: undefined })}><strong>{name}</strong><span>{number(count)}</span></Link>)}</div>
      {!results.length && <p>No results are available for this selection.</p>}
    </section>
    <ResultsTable rows={results} query={{ ...query, view: path }} />
  </>;
}
