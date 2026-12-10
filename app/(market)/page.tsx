import Form from 'next/form';
import Link from 'next/link';
import s from './overview.module.css';
import { currentDataset } from '../../lib/data/dataset';
import { monthLabel, number } from '../../lib/format';
import { url, type Query } from '../../lib/query';
import { overviewMetrics } from '../../lib/metrics/insights';
import { AutoSelect } from '../components/controls';
import { AddFilters, FilterChips, HiddenQuery, REACH_TITLE, SwitchChip } from '../components/filters';
import { Icon } from '../components/icons';
import { PageHead } from '../components/page-head';
import { SaveReport } from '../components/save-report';
import { JOBS_PATH } from '../../lib/metrics/jobs';
import { filterQuery, readFilter, type Filter } from '../../lib/metrics/filter';
import { clearHref, explorerHref, filterChips, filterOptions, OVERVIEW_PATH, selectionLabel, type Chip, type FilterOptions } from '../../lib/metrics/explorer';
import {
  CantonPanel, DemandPanel, EmployersPanel, EntryBarrierPanel, LanguagesPanel, RolesPanel, SkillsPanel, TechnologiesPanel, TrendsPanel,
  type Metrics,
} from './panels';
import { InsightCards, KeyFigures } from './cards';

const linkProps = { scroll: false, prefetch: false } as const;

/**
 * The Overview: key figures and the cross-filtered panels (docs/metrics.md), in the redesign's layout
 * (docs/redesign-plan.md step 3): the map across, then pairs of panels of similar height.
 */
export default async function Overview({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db, staff } = await currentDataset();
  const loaded = db && await (async () => {
    const filter = await readFilter(db, query);
    return { filter, metrics: await overviewMetrics(db, filter), chips: await filterChips(db, filter), options: await filterOptions(db) };
  })();
  // Staff can save the view for the team (docs/insights-plan.md I10).
  const save = staff && db && loaded
    ? { path: url(OVERVIEW_PATH, filterQuery(loaded.filter)), suggested: `Overview · ${await selectionLabel(db, loaded.filter)}` } : null;

  return <>
    <PageHead title="Swiss IT job market" data>{save && <SaveReport {...save} />}</PageHead>
    {!loaded && <section className="panel"><h2>{kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}</h2>
      <p>{kind === 'demo'
        ? <>The demo data could not be opened on this server. <Link className="text-link" href="/signin">Sign in</Link> to see the real market.</>
        : 'Configure PostgreSQL or enable the local development database (see the README).'}</p></section>}
    {loaded && <Dashboard {...loaded} />}
  </>;
}

function Dashboard({ filter, metrics, chips, options }: { filter: Filter; metrics: Metrics; chips: Chip[]; options: FilterOptions }) {
  const empty = !metrics.postings.data.total;
  return <div className={s.root}>
    <FilterBar filter={filter} metrics={metrics} chips={chips} options={options} />
    {empty ? <section className="panel"><h2>No IT jobs match these filters</h2>
      <p>Remove a filter above, or <Link className="text-link" href={clearHref(filter)} {...linkProps}>clear all filters</Link> to see the whole market again.</p></section>
      : <>
        <KeyFigures filter={filter} metrics={metrics} />
        <InsightCards filter={filter} metrics={metrics} />
        <CantonPanel result={metrics.cantons} filter={filter} />
        <div className={s.pair}>
          <RolesPanel result={metrics.roles} filter={filter} />
          <SkillsPanel hard={metrics.hardSkills} soft={metrics.softSkills} filter={filter} />
        </div>
        <div className={s.pair}>
          <TechnologiesPanel result={metrics.technologies} filter={filter} />
          <LanguagesPanel result={metrics.languages} filter={filter} />
        </div>
        <DemandPanel result={metrics.demand} filter={filter} />
        <div className={s.pair}>
          <EmployersPanel result={metrics.employers} filter={filter} />
          <EntryBarrierPanel result={metrics.entryBarrier} filter={filter} />
        </div>
        <TrendsPanel result={metrics.trends} filter={filter} />
      </>}
  </div>;
}

/**
 * Above everything it scopes, kept in view while the page scrolls: the selects that add a canton, a profession or
 * an employer, the period, the on/off filters and the active filters as chips. Every change applies at once.
 */
function FilterBar({ filter, metrics, chips, options }: { filter: Filter; metrics: Metrics; chips: Chip[]; options: FilterOptions }) {
  const months = metrics.demand.data.months.map(row => ({ value: row.month, label: monthLabel(row.month) }));
  const toggles = [
    { label: 'Open to beginners', on: filter.entry, href: explorerHref(filter, next => { next.entry = !next.entry; }), title: 'Only jobs that say they are open to beginners' },
    { label: 'For our learners', on: filter.reach, href: explorerHref(filter, next => { next.reach = !next.reach; }), title: REACH_TITLE },
    { label: 'Direct employers', on: filter.excludeAgencies, href: explorerHref(filter, next => { next.excludeAgencies = !next.excludeAgencies; }), title: 'Leave out jobs posted through recruitment agencies' },
    { label: 'Hide stale', on: filter.excludeStale, href: explorerHref(filter, next => { next.excludeStale = !next.excludeStale; }), title: 'Leave out jobs created more than 365 days before the as-of date' },
  ];
  const total = metrics.postings.data.total;
  return <>
    <section className={s.filterBar} aria-label="Filters">
      <div className={s.filterRow}>
        <AddFilters action={OVERVIEW_PATH} keep={filterQuery(filter)} filter={filter} options={options} keys={['canton', 'role', 'occ', 'company']} />
        <span className={s.divider} aria-hidden="true" />
        <Form className={s.period} action={OVERVIEW_PATH} scroll={false} prefetch={false}>
          <HiddenQuery query={filterQuery({ ...filter, from: null, to: null })} />
          <label><span>From</span><AutoSelect name="from" label="Created from" defaultValue={filter.from ?? ''}
            options={[{ value: '', label: 'Any month' }, ...months]} /></label>
          <label><span>to</span><AutoSelect name="to" label="Created until" defaultValue={filter.to ?? ''}
            options={[{ value: '', label: 'Any month' }, ...months]} /></label>
          <noscript><button className="quiet">Apply</button></noscript>
        </Form>
        <span className={s.selection}><b>{number(total)}</b> {total === 1 ? 'job' : 'jobs'}</span>
        {total > 0 && <Link className="button quiet" href={url(JOBS_PATH, filterQuery(filter))} prefetch={false}>Show jobs<Icon name="arrow" size={15} className="go" /></Link>}
      </div>
      <div className={s.filterRow}>
        {toggles.map(toggle => <Link key={toggle.label} className={s.toggle} href={toggle.href} {...linkProps} data-on={String(toggle.on)}
          title={toggle.title}><i aria-hidden="true" />{toggle.label}<span className="sr-only">{toggle.on ? ' (on)' : ' (off)'}</span></Link>)}
        <FilterChips chips={chips} clearHref={clearHref(filter)}>
          {filter.skill.length > 1 && <SwitchChip href={explorerHref(filter, next => { next.skillMatch = next.skillMatch === 'all' ? 'any' : 'all'; })}
            group="Skills" label={filter.skillMatch === 'all' ? 'all of them' : 'any of them'} />}
        </FilterChips>
      </div>
    </section>
    {metrics.postings.notes.map(note => <p key={note} className="notice" role="status">{note}</p>)}
  </>;
}
