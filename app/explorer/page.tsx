import Link from 'next/link';
import Shell from '../shell';
import s from './explorer.module.css';
import { staffRole } from '../../lib/access';
import { database, databaseEnabled } from '../../lib/db';
import type { Query } from '../../lib/analytics';
import { number } from '../../lib/market';
import { allMetrics } from '../../lib/metrics';
import { filterQuery, readFilter, type Filter } from '../../lib/metrics/filter';
import { clearHref, explorerHref, EXPLORER_PATH, filterChips, type Chip } from '../../lib/metrics/explorer';
import {
  CantonPanel, DemandPanel, EmployersPanel, EntryBarrierPanel, HardSkillsPanel, LanguagesPanel, RolesPanel, SoftSkillsPanel,
  SourceLine, TrendsPanel, monthLabel, percent, type Metrics,
} from './panels';

const linkProps = { scroll: false, prefetch: false } as const;

export default async function Explorer({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const role = await staffRole();
  const loaded = role && databaseEnabled()
    ? await database().then(async db => {
      const filter = await readFilter(db, query);
      return { filter, metrics: await allMetrics(db, filter), chips: await filterChips(db, filter) };
    })
    : null;

  return <Shell path={EXPLORER_PATH}>
    <div className="hero"><div><p className="eyebrow">MVP SKELETON · X28 TEST SAMPLE</p><h1>Market explorer<span>.</span></h1>
      <p>IT job postings in the x28 sample: where they are, which roles, skills and languages they ask for, who posts them and how high the entry barrier is. Every click filters every panel.</p></div></div>
    {!role && <section className="panel"><h2>Staff access</h2><p>This page is for signed-in staff while the x28 licence for showing the data is open.</p><Link className="text-link" href="/studio">Sign in through Data Studio</Link></section>}
    {role && !loaded && <section className="panel"><h2>Storage unavailable</h2><p>Configure PostgreSQL or enable the local development database.</p></section>}
    {loaded && <Dashboard {...loaded} />}
  </Shell>;
}

function Dashboard({ filter, metrics, chips }: { filter: Filter; metrics: Metrics; chips: Chip[] }) {
  return <div className={s.root}>
    <FilterBar filter={filter} metrics={metrics} chips={chips} />
    <Kpis filter={filter} metrics={metrics} />
    <div className={s.grid}>
      <CantonPanel result={metrics.cantons} filter={filter} />
      <RolesPanel result={metrics.roles} filter={filter} />
      <HardSkillsPanel result={metrics.hardSkills} filter={filter} />
      <SoftSkillsPanel result={metrics.softSkills} filter={filter} />
      <LanguagesPanel result={metrics.languages} filter={filter} />
      <EntryBarrierPanel result={metrics.entryBarrier} filter={filter} />
      <EmployersPanel result={metrics.employers} filter={filter} />
      <DemandPanel result={metrics.demand} filter={filter} />
      <TrendsPanel result={metrics.trends} filter={filter} />
    </div>
  </div>;
}

function FilterBar({ filter, metrics, chips }: { filter: Filter; metrics: Metrics; chips: Chip[] }) {
  const months = metrics.demand.data.months.map(row => row.month);
  const hidden = Object.entries(filterQuery({ ...filter, from: null, to: null }))
    .flatMap(([key, value]) => [value ?? []].flat().map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />));
  const toggles = [
    { label: 'Entry-level only', on: filter.entry, href: explorerHref(filter, next => { next.entry = !next.entry; }), title: 'Only jobs resolved as entry level' },
    { label: 'Without agencies', on: filter.excludeAgencies, href: explorerHref(filter, next => { next.excludeAgencies = !next.excludeAgencies; }), title: 'Leave out jobs posted through recruitment agencies' },
    { label: 'Without stale postings', on: filter.excludeStale, href: explorerHref(filter, next => { next.excludeStale = !next.excludeStale; }), title: 'Leave out jobs created more than 365 days before the as-of date' },
  ];
  return <section className={s.filterBar} aria-label="Filters">
    <div className={s.controls}>
      <form className={s.period} action={EXPLORER_PATH}>
        {hidden}
        <label>Created from<select name="from" defaultValue={filter.from ?? ''}><option value="">Any month</option>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label>
        <label>to<select name="to" defaultValue={filter.to ?? ''}><option value="">Any month</option>
          {months.map(month => <option key={month} value={month}>{monthLabel(month)}</option>)}</select></label>
        <button>Apply</button>
      </form>
      <div className={s.toggles}>
        {toggles.map(toggle => <Link key={toggle.label} className={s.toggle} href={toggle.href} {...linkProps} data-on={String(toggle.on)}
          title={toggle.title}>{toggle.label}<span className={s.srOnly}>{toggle.on ? ' (on)' : ' (off)'}</span></Link>)}
      </div>
    </div>
    <div className={s.chips}>
      {chips.length ? <>
        <span>Filtered by</span>
        {chips.map(chip => <Link key={chip.href + chip.label} className={s.chip} href={chip.href} {...linkProps} aria-label={`Remove filter ${chip.group}: ${chip.label}`}>
          <small>{chip.group}</small><b>{chip.label}</b><i aria-hidden="true">×</i></Link>)}
        {filter.skill.length > 1 && <Link className={s.chip} href={explorerHref(filter, next => { next.skillMatch = next.skillMatch === 'all' ? 'any' : 'all'; })} {...linkProps}>
          <small>Skills</small><b>{filter.skillMatch === 'all' ? 'all of them' : 'any of them'}</b><i aria-hidden="true">⇄</i></Link>}
        <Link className={s.clear} href={clearHref(filter)} {...linkProps}>Clear all</Link>
      </> : <span>No filters: all IT postings in the sample. Click any bar, canton or month to filter.</span>}
    </div>
    {metrics.postings.notes.map(note => <p key={note} className={s.notice} role="status">{note}</p>)}
  </section>;
}

function Kpis({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { postings, languages, employers } = metrics;
  const data = postings.data;
  const german = languages.data.germanNotRequired;
  return <section aria-label="Key figures">
    <div className={s.kpis}>
      <div className={s.kpi}><span>IT postings</span><strong>{number(data.total)}</strong><small>in this selection</small></div>
      <Link className={s.kpi} href={explorerHref(filter, next => { next.entry = !next.entry; })} {...linkProps} data-on={String(filter.entry)}
        title={filter.entry ? 'Show all jobs again' : 'Show only entry-level jobs'}>
        <span>Entry level</span><strong>{percent(data.entryShare, postings.base)}</strong>
        <small>{number(data.entry)} of {number(postings.base)} jobs · {filter.entry ? 'showing only these' : 'click to show only these'}</small>
      </Link>
      <div className={s.kpi}><span>Entry level not stated</span><strong>{percent(data.unknownShare, postings.base)}</strong><small>{number(data.unknown)} jobs</small></div>
      <div className={s.kpi}><span>German not required</span><strong>{percent(german.share, german.base)}</strong>
        <small>{number(german.count)} of {number(german.base)} jobs that state a language</small></div>
      <div className={s.kpi}><span>Through agencies</span><strong>{percent(employers.data.agencyShare, employers.base)}</strong>
        <small>of {number(employers.base)} jobs</small></div>
    </div>
    <p className={s.periods}><SourceLine source={postings.source} /></p>
  </section>;
}
