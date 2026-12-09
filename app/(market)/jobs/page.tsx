import Link from 'next/link';
import s from './jobs.module.css';
import { JobDetailView } from './detail';
import { JobLink } from './job-link';
import { AutoSelect } from '../../components/controls';
import { currentDataset } from '../../../lib/data/dataset';
import { number } from '../../../lib/format';
import { url, type Query } from '../../../lib/query';
import { emptyFilter, filterQuery, readFilter, type Filter } from '../../../lib/metrics/filter';
import { filterChips, filterHref, type Chip, type FilterChange } from '../../../lib/metrics/explorer';
import { JOBS_PATH, jobDetail, jobList, jobPath, jobsQuery, readJobsState, type JobList, type JobRow, type JobsState } from '../../../lib/metrics/jobs';

/** Jobs: the postings that match the filter, 25 per page, with the selected one beside the list (mockup "jobs"). */
export default async function Jobs({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db, staff } = await currentDataset();
  if (!db) return <>
    <Head />
    <section className="panel"><h2>{kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}</h2>
      <p>The postings could not be opened on this server.</p></section>
  </>;
  const filter = await readFilter(db, query);
  const state = readJobsState(query);
  const list = await jobList(db, filter, state);
  const picked = state.job ? await jobDetail(db, state.job) : null;
  const shown = picked ?? (list.rows[0] ? await jobDetail(db, list.rows[0].id) : null);
  // The list as it is now (filter, order, page), without a selected posting.
  const listQuery = { ...filterQuery(filter), ...jobsQuery({ sort: state.sort, page: list.page }) };
  // A filter change starts again on page 1 with nothing selected.
  const filterLink = (change: FilterChange) => filterHref(JOBS_PATH, filter, change, jobsQuery({ sort: state.sort }));
  const chips = await filterChips(db, filter, filterLink);

  return <>
    <Head />
    <FilterRow filter={filter} chips={chips} state={state} filterLink={filterLink} />
    <div className={s.split} data-picked={String(Boolean(picked))}>
      <section className={s.list} aria-label="Matching jobs">
        <div className={s.listHead}><b>{number(list.total)} {list.total === 1 ? 'job' : 'jobs'}</b>
          <span>{state.sort === 'oldest' ? 'oldest first' : 'newest first'}</span></div>
        {list.rows.length ? <ul className={s.jobs}>
          {list.rows.map(row => <li key={row.id}>
            <JobLink href={url(JOBS_PATH, { ...listQuery, job: row.id })} current={row.id === shown?.id} className={s.job}><Card row={row} /></JobLink>
          </li>)}
        </ul> : <p className={s.empty}>No jobs match these filters. Remove a filter to see more.</p>}
        <Pager list={list} filter={filter} state={state} />
      </section>
      {shown && <JobDetailView job={shown} staff={Boolean(staff)} demo={kind === 'demo'} total={list.total}
        listHref={url(JOBS_PATH, listQuery)} pageHref={url(jobPath(shown.id), listQuery)} />}
    </div>
  </>;
}

function Head() {
  return <div className="page-head"><div><h1>Jobs<span>.</span></h1>
    <p>The postings behind every number. Filters come with you from the Overview and the Builder.</p></div></div>;
}

function FilterRow({ filter, chips, state, filterLink }: { filter: Filter; chips: Chip[]; state: JobsState; filterLink: (change: FilterChange) => string }) {
  const flags = [
    { on: filter.entry, chip: 'Open to beginners', add: '+ Open to beginners', change: (next: Filter) => { next.entry = !next.entry; } },
    { on: filter.excludeAgencies, chip: 'Direct employers', add: '+ Direct employers only', change: (next: Filter) => { next.excludeAgencies = !next.excludeAgencies; } },
    { on: filter.excludeStale, chip: 'No stale postings', add: '+ Hide stale postings', change: (next: Filter) => { next.excludeStale = !next.excludeStale; } },
  ];
  const any = chips.length > 0 || flags.some(flag => flag.on);
  const hidden = Object.entries(filterQuery(filter)).flatMap(([key, value]) =>
    [value ?? []].flat().map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />));
  return <section className={s.bar} aria-label="Filters">
    {chips.map(chip => <Link key={chip.href + chip.label} className={s.chip} href={chip.href} prefetch={false} aria-label={`Remove filter ${chip.group}: ${chip.label}`}>
      <small>{chip.group}</small>{chip.label}<i aria-hidden="true">✕</i></Link>)}
    {flags.filter(flag => flag.on).map(flag => <Link key={flag.chip} className={s.chip} href={filterLink(flag.change)} prefetch={false}
      aria-label={`Remove filter: ${flag.chip}`}>{flag.chip}<i aria-hidden="true">✕</i></Link>)}
    {any && <Link className={s.clear} href={filterLink(next => { Object.assign(next, emptyFilter()); })} prefetch={false}>Clear all</Link>}
    {!any && <span className={s.none}>No filters: every IT posting.</span>}
    {flags.filter(flag => !flag.on).map(flag => <Link key={flag.add} className={s.toggle} href={filterLink(flag.change)} prefetch={false}>{flag.add}</Link>)}
    <div className={s.barEnd}>
      <form key={state.sort} action={JOBS_PATH}>
        {hidden}
        <AutoSelect name="sort" label="Order" defaultValue={state.sort} options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }]} />
        <noscript><button className="quiet">Apply</button></noscript>
      </form>
      <a className="button quiet" href={url(`${JOBS_PATH}/export`, { ...filterQuery(filter), ...jobsQuery({ sort: state.sort }) })} download>Download CSV</a>
    </div>
  </section>;
}

const remoteLabels: Record<string, string> = { hybrid: 'Hybrid', remote: 'Remote' };

function Card({ row }: { row: JobRow }) {
  return <>
    <span className={s.title}>{row.title}</span>
    <span className={s.date}>{shortDate(row.created)}</span>
    <span className={s.meta}>{row.company}{row.cantons.length > 0 && <> · {row.cantons.join(', ')}</>}</span>
    <span className={s.tags}>
      <span className={s.pill} data-kind="role">{row.roleFamily}</span>
      {row.entry && <span className={s.pill} data-kind="entry">Open to beginners</span>}
      {row.languages.length > 0 && <span className={s.pill}>{row.languages.join(' + ')}</span>}
      {row.remote && remoteLabels[row.remote] && <span className={s.pill}>{remoteLabels[row.remote]}</span>}
      {row.agency && <span className={s.pill}>Agency</span>}
      {row.stale && <span className={s.pill} data-kind="stale">Stale</span>}
    </span>
  </>;
}

function Pager({ list, filter, state }: { list: JobList; filter: Filter; state: JobsState }) {
  if (!list.total) return null;
  const href = (page: number) => url(JOBS_PATH, { ...filterQuery(filter), ...jobsQuery({ sort: state.sort, page }) });
  return <div className={s.pager}>
    <span>{number(list.first)}–{number(list.first + list.rows.length - 1)} of {number(list.total)}</span>
    {list.pages > 1 && <nav aria-label="Pages">
      {list.page > 1 ? <Link className="button quiet" href={href(list.page - 1)} prefetch={false}>← Previous</Link> : <span aria-disabled="true">← Previous</span>}
      {list.page < list.pages ? <Link className="button quiet" href={href(list.page + 1)} prefetch={false}>Next →</Link> : <span aria-disabled="true">Next →</span>}
    </nav>}
  </div>;
}

/** "28 Nov", with the year when it is not this year. */
function shortDate(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  const thisYear = day.getUTCFullYear() === new Date().getUTCFullYear();
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: thisYear ? undefined : 'numeric', timeZone: 'UTC' }).format(day);
}
