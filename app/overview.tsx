import Link from 'next/link';
import { cantons, monthLabel, months, number, referenceDate, seniorities, type Posting } from '../lib/market';
import { filterPostings, groups, reportingDate, url, type Query } from '../lib/analytics';
import { Filters } from './explorer';

function observedMonths(rows: Posting[], mode: string) {
  if (mode === 'demo' && !rows.length) return [];
  if (mode === 'demo' && rows.every(row => row.id.startsWith('demo-'))) return months;
  return [...new Set(rows.map(row => row.date.slice(0, 7)))].sort().slice(-6);
}

function lastDay(month: string) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

export default function Overview({ rows, query, mode, targetRoles }: { rows: Posting[]; query: Query; mode: string; targetRoles: string[] }) {
  const newQuery = { ...query, active: undefined };
  const matching = filterPostings(rows, newQuery);
  const monthQuery = (month: string) => {
    const start = month + '-01';
    const end = lastDay(month);
    const from = reportingDate(newQuery, 'from');
    const to = reportingDate(newQuery, 'to');
    return { ...newQuery, from: from > start ? from : start, to: to && to < end ? to : end };
  };
  const periods = observedMonths(matching, mode).filter(month => {
    const { from, to } = monthQuery(month);
    return from <= to;
  });
  const latestMonth = periods.at(-1);
  const defaultSnapshot = mode === 'demo' && (!latestMonth || latestMonth <= '2026-11') ? referenceDate : latestMonth ? lastDay(latestMonth) : referenceDate;
  const snapshot = reportingDate(query, 'active') || defaultSnapshot;
  const newCounts = periods.map(month => matching.filter(row => row.date.startsWith(month)).length);
  const regions = groups(matching, row => row.locations.length ? row.locations : ['Unknown']);
  const latest = newCounts.at(-1) ?? 0;
  const active = filterPostings(rows, { ...query, active: snapshot }).length;
  const period = periods.length ? `${monthLabel(periods[0])} ${periods[0].slice(0,4)} – ${monthLabel(latestMonth!)} ${latestMonth!.slice(0,4)}` : 'No matching period';
  const cards = [
    { value: matching.length, title: 'New postings', note: 'First observed in selected period', href: url('/roles', newQuery) },
    { value: active, title: 'Active postings', note: 'Snapshot on ' + snapshot, href: url('/roles', query, { active: snapshot, from: undefined, to: undefined }) },
    { value: latest, title: 'New in latest month', note: latestMonth ?? 'No matching period', href: latestMonth ? url('/roles', monthQuery(latestMonth)) : url('/roles', newQuery) },
    { value: new Set(matching.filter(row => targetRoles.includes(row.role)).map(row => row.role)).size, title: 'Tracked role families', note: 'With observed demand', href: url('/roles', newQuery) },
  ];
  return <>
    <div className="overview-hero">
      <div className="overview-intro">
        <p className="eyebrow">SWISS LABOUR MARKET</p>
        <h1>Market<br />overview<span>.</span></h1>
        <p className="overview-description">Explore Swiss hiring demand and the skills that open doors across industries.</p>
        <div className="overview-actions">
          <Link className="primary-link" href={url('/roles', newQuery)}>Explore roles <span aria-hidden="true">↗</span></Link>
          <a href="#market-filters" className="quiet-link">Filter data <span aria-hidden="true">↓</span></a>
        </div>
      </div>
      <section className="demand-feature" aria-labelledby="demand-title">
        <div className="feature-heading">
          <div><h2 id="demand-title">Demand over time</h2><p>New postings by month</p></div>
          <span className="feature-period">{period}</span>
        </div>
        {periods.length ? <div className="chart">
          {periods.map((month, i) => <Link
            href={url('/roles', monthQuery(month))} key={month} className="column"
            aria-label={`${monthLabel(month)} ${month.slice(0,4)}, ${newCounts[i]} new postings`}
          >
            <span>{newCounts[i]}</span><i style={{ height: `${newCounts[i] / Math.max(1, ...newCounts) * 148}px` }} /><small>{monthLabel(month)}</small>
          </Link>)}
        </div> : <p>There are no published postings for this selection.</p>}
      </section>
    </div>
    <div className="metrics">
      {cards.map(({ value, title, note, href }) => <Link className="metric" href={href} key={title}>
        <span>{title}</span><strong>{number(value)}</strong><small>{note}</small><span className="arrow" aria-hidden="true">↗</span>
      </Link>)}
    </div>
    <div className="coverage-note">
      <span>Observed online demand</span>
      {mode === 'demo' && <span>Synthetic postings and employers · Snapshot 30 Nov 2026</span>}
    </div>
    <div className="dashboard-grid overview-comparisons">
      <section className="panel"><div className="panel-heading"><div><h2>Demand by canton</h2><p>Distinct postings per location</p></div></div>
        <div className="bars">{regions.slice(0, 6).map(([code, count]) => <Link href={url('/roles', newQuery, { canton: code })} key={code}><span>{cantons[code] ?? code}</span><i><b style={{ width: `${count / regions[0][1] * 100}%` }} /></i><strong>{count}</strong></Link>)}</div>
        {regions.some(([code]) => code === 'Unknown') && <p><Link className="text-link" href={url('/roles', newQuery, { canton: 'Unknown' })}>{regions.find(([code]) => code === 'Unknown')?.[1]} postings with unknown canton</Link></p>}
      </section>
      <section className="panel pathway"><h2>Two ways to explore</h2><div><Link href={url('/roles', newQuery)}><strong>From roles to skills</strong><small>See the skills employers ask for in your target roles.</small><span aria-hidden="true">↗</span></Link><Link href={url('/skills', newQuery)}><strong>From skills to roles</strong><small>Find occupations that use a skill across industries.</small><span aria-hidden="true">↗</span></Link></div></section>
    </div>
    <div className="dashboard-grid">
      <section className="panel"><h2>Frequently requested skills</h2><div className="group-grid">{groups(matching, row => row.skills.filter(skill => skill.use === 'Required').map(skill => skill.name)).slice(0, 8).map(([name, count]) => <Link href={url('/skills', newQuery, { skill: name, use: 'Required' })} key={name}>{name}<strong>{count}</strong></Link>)}</div></section>
      <section className="panel"><h2>Employer industries</h2><div className="group-grid">{groups(matching, row => [row.industry]).map(([name, count]) => <Link href={url('/roles', newQuery, { industry: name })} key={name}>{name}<strong>{count}</strong></Link>)}</div></section>
    </div>
    <div className="dashboard-grid">
      <section className="panel"><h2>Seniority and early career</h2>
        <p>Distinct new postings out of {number(matching.length)} in the current selection. Internship counts can overlap seniority counts.</p>
        <div className="group-grid">
          {seniorities.filter(level => !query.seniority || query.seniority === level).map(level => <Link key={level} href={url('/roles', newQuery, { seniority: level })}>{level}<strong>{number(matching.filter(row => row.seniority === level).length)}</strong></Link>)}
          <Link href={url('/roles', newQuery, { internship: 'yes' })}>Internships<strong>{number(matching.filter(row => row.internship).length)}</strong></Link>
        </div>
      </section>
      <section className="panel"><h2>Source coverage</h2>
        <p>Distinct new postings by recorded source. Sources may cover different employers and dates.</p>
        <div className="group-grid">{groups(matching, row => [row.source]).map(([name, count]) => <Link href={url('/roles', newQuery, { source: name })} key={name}>{name}<strong>{number(count)}</strong></Link>)}</div>
        {!matching.length && <p>No published source observations match the selection.</p>}
      </section>
    </div>
    <div id="market-filters"><Filters key={url('/', query)} path="/" query={query} rows={rows} /></div>
    <details className="panel"><summary>Definitions and coverage</summary><p>Observed online demand counts distinct published postings. New counts use first posting dates. Active counts include postings first listed on or before the snapshot whose closure date falls after it or is missing. Unknown closure dates can overstate active demand.</p><p>Exact title, employer and date matches across imports are reviewed as possible duplicates. Reposts with changed dates may remain separate. Multi-canton postings count once nationally and once per known canton. Missing locations stay unknown.</p>{mode === 'demo' && <p>Synthetic baseline snapshot refreshed on 30 November 2026.</p>}</details>
  </>;
}
