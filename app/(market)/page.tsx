import Link from 'next/link';
import s from './overview.module.css';
import { currentDataset } from '../../lib/data/dataset';
import { monthLabel, number, percent } from '../../lib/format';
import { url, type Query } from '../../lib/query';
import { allMetrics } from '../../lib/metrics';
import { FilterChips, SwitchChip } from '../components/filters';
import { JOBS_PATH } from '../../lib/metrics/jobs';
import { filterQuery, readFilter, type Filter } from '../../lib/metrics/filter';
import { clearHref, explorerHref, filterChips, OVERVIEW_PATH, type Chip } from '../../lib/metrics/explorer';
import {
  CantonPanel, DemandPanel, EmployersPanel, EntryBarrierPanel, LanguagesPanel, RolesPanel, SkillsPanel, TrendsPanel,
  type Metrics,
} from './panels';

const linkProps = { scroll: false, prefetch: false } as const;

/** The Overview: key figures and the cross-filtered panels (docs/metrics.md), laid out as mockup variant A. */
export default async function Overview({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db } = await currentDataset();
  const loaded = db && await (async () => {
    const filter = await readFilter(db, query);
    return { filter, metrics: await allMetrics(db, filter), chips: await filterChips(db, filter) };
  })();

  return <>
    <div className="page-head"><div><h1>Swiss IT job market<span>.</span></h1>
      <p>Where IT jobs are, which roles and skills employers ask for, and how open they are to beginners.
        Click any bar, canton or month to filter the whole page.</p></div></div>
    {!loaded && <section className="panel"><h2>{kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}</h2>
      <p>{kind === 'demo'
        ? <>The demo data could not be opened on this server. <Link className="text-link" href="/signin">Sign in</Link> to see the real market.</>
        : 'Configure PostgreSQL or enable the local development database (see the README).'}</p></section>}
    {loaded && <Dashboard {...loaded} />}
  </>;
}

function Dashboard({ filter, metrics, chips }: { filter: Filter; metrics: Metrics; chips: Chip[] }) {
  if (!metrics.postings.data.total) return <div className={s.root}>
    <FilterBar filter={filter} metrics={metrics} chips={chips} />
    <section className="panel"><h2>No IT jobs match these filters</h2>
      <p>Remove a filter above, or <Link className="text-link" href={clearHref(filter)} {...linkProps}>clear all filters</Link> to see the whole market again.</p></section>
  </div>;
  return <div className={s.root}>
    <FilterBar filter={filter} metrics={metrics} chips={chips} />
    <Kpis filter={filter} metrics={metrics} />
    <div className={s.grid}>
      <CantonPanel result={metrics.cantons} filter={filter} />
      <RolesPanel result={metrics.roles} filter={filter} />
      <SkillsPanel hard={metrics.hardSkills} soft={metrics.softSkills} filter={filter} />
      <LanguagesPanel result={metrics.languages} filter={filter} />
      <EntryBarrierPanel result={metrics.entryBarrier} filter={filter} />
      <EmployersPanel result={metrics.employers} filter={filter} />
      <div className={s.stack}>
        <DemandPanel result={metrics.demand} filter={filter} />
        <TrendsPanel result={metrics.trends} filter={filter} />
      </div>
    </div>
  </div>;
}

function FilterBar({ filter, metrics, chips }: { filter: Filter; metrics: Metrics; chips: Chip[] }) {
  const months = metrics.demand.data.months.map(row => row.month);
  const hidden = Object.entries(filterQuery({ ...filter, from: null, to: null }))
    .flatMap(([key, value]) => [value ?? []].flat().map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />));
  const toggles = [
    { label: 'Open to beginners only', on: filter.entry, href: explorerHref(filter, next => { next.entry = !next.entry; }), title: 'Only jobs that say they are open to beginners' },
    { label: 'Direct employers only', on: filter.excludeAgencies, href: explorerHref(filter, next => { next.excludeAgencies = !next.excludeAgencies; }), title: 'Leave out jobs posted through recruitment agencies' },
    { label: 'Hide stale postings', on: filter.excludeStale, href: explorerHref(filter, next => { next.excludeStale = !next.excludeStale; }), title: 'Leave out jobs created more than 365 days before the as-of date' },
  ];
  return <section className={s.filterBar} aria-label="Filters">
    <div className={s.controls}>
      <form className={s.period} action={OVERVIEW_PATH}>
        {hidden}
        <label><span>Created from</span><select name="from" defaultValue={filter.from ?? ''}><option value="">Any month</option>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label>
        <label><span>to</span><select name="to" defaultValue={filter.to ?? ''}><option value="">Any month</option>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label>
        <button className="quiet">Apply</button>
      </form>
      {toggles.map(toggle => <Link key={toggle.label} className={s.toggle} href={toggle.href} {...linkProps} data-on={String(toggle.on)}
        title={toggle.title}><i aria-hidden="true" />{toggle.label}<span className={s.srOnly}>{toggle.on ? ' (on)' : ' (off)'}</span></Link>)}
      <span className={s.selection}><b>{number(metrics.postings.data.total)}</b> IT jobs in this selection
        {metrics.postings.data.total > 0 && <Link className={s.showJobs} href={url(JOBS_PATH, filterQuery(filter))} prefetch={false}>Show these jobs →</Link>}</span>
    </div>
    <FilterChips chips={chips} clearHref={clearHref(filter)} empty="No filters yet: every IT posting is counted. Click a bar, canton or month to filter.">
      {filter.skill.length > 1 && <SwitchChip href={explorerHref(filter, next => { next.skillMatch = next.skillMatch === 'all' ? 'any' : 'all'; })}
        group="Skills" label={filter.skillMatch === 'all' ? 'all of them' : 'any of them'} />}
    </FilterChips>
    {metrics.postings.notes.map(note => <p key={note} className={s.notice} role="status">{note}</p>)}
  </section>;
}

function Kpis({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { postings, languages, employers } = metrics;
  const data = postings.data;
  const german = languages.data.germanNotRequired;
  return <section className={s.kpis} aria-label="Key figures">
    <div className={s.kpi} data-lead="true"><span>IT jobs</span><strong>{number(data.total)}</strong><small>in this selection</small></div>
    <Link className={s.kpi} href={explorerHref(filter, next => { next.entry = !next.entry; })} {...linkProps} data-on={String(filter.entry)}
      title={filter.entry ? 'Show all jobs again' : 'Show only jobs open to beginners'}>
      <span>Open to beginners</span><strong>{percent(data.entryShare, postings.base)}</strong>
      <small>{number(data.entry)} of {number(postings.base)} jobs · {filter.entry ? 'showing only these' : 'click to show only these'}</small>
    </Link>
    <div className={s.kpi}><span>Beginner status unclear</span><strong>{percent(data.unknownShare, postings.base)}</strong><small>{number(data.unknown)} postings do not say</small></div>
    <div className={s.kpi}><span>German not required</span><strong>{percent(german.share, german.base)}</strong>
      <small>{number(german.count)} of {number(german.base)} jobs that name a language</small></div>
    <div className={s.kpi}><span>Through agencies</span><strong>{percent(employers.data.agencyShare, employers.base)}</strong>
      <small>posted by recruitment agencies</small></div>
  </section>;
}
