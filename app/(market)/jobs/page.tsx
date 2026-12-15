import Form from 'next/form';
import Link from 'next/link';
import s from './jobs.module.css';
import { JobDetailView } from './detail';
import { JobLink } from './job-link';
import { AutoSelect } from '../../components/controls';
import { currentDataset } from '../../../lib/data/dataset';
import { number } from '../../../lib/format';
import { url, type Query } from '../../../lib/query';
import { filterQuery, readFilter, type Filter } from '../../../lib/metrics/filter';
import { clearAll, filterChips, filterHref, filterOptions, levelLabels, type FilterChange } from '../../../lib/metrics/explorer';
import { AddFilters, FilterChips, filterFlags } from '../../components/filters';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { Icon } from '../../components/icons';
import { JOBS_PATH, jobDetail, jobList, jobPath, jobsQuery, readJobsState, type JobList, type JobRow, type JobsState } from '../../../lib/metrics/jobs';

/** Jobs: the postings that match the filter, 25 per page, with the selected one beside the list (mockup "jobs"). */
export default async function Jobs({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db, staff } = await currentDataset();
  if (!db) return <>
    <Head />
    <Panel title={kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}>
      <p className="empty">The postings could not be opened on this server.</p>
    </Panel>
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
  const options = await filterOptions(db);

  return <>
    <Head />
    <section className={s.bar} aria-label="Filters">
      <AddFilters flags={filterFlags(filter, filterLink)} action={JOBS_PATH} keep={{ ...filterQuery(filter), ...jobsQuery({ sort: state.sort }) }} filter={filter} options={options}
        keys={['canton', 'role', 'occ', 'company', 'skill', 'level', 'source']} />
      <FilterChips chips={chips} flags={filterFlags(filter, filterLink)} clearHref={filterLink(clearAll)} />
    </section>
    <div className={s.split} data-picked={String(Boolean(picked))}>
      <section className={s.list} aria-label="Matching jobs">
        <ListHead filter={filter} state={state} total={list.total} />
        {list.rows.length ? <ul className={s.jobs}>
          {list.rows.map(row => <li key={row.id}>
            <JobLink href={url(JOBS_PATH, { ...listQuery, job: row.id })} current={row.id === shown?.id} className={s.job}><Card row={row} /></JobLink>
          </li>)}
        </ul> : <p className="empty">No jobs match these filters. Remove a filter to see more.</p>}
        <Pager list={list} filter={filter} state={state} />
      </section>
      {shown && <JobDetailView job={shown} staff={Boolean(staff)} demo={kind === 'demo'} total={list.total}
        listHref={url(JOBS_PATH, listQuery)} pageHref={url(jobPath(shown.id), listQuery)} />}
    </div>
  </>;
}

function Head() {
  return <PageHead title="Jobs" data />;
}

/** The list's head: how many jobs, their order and the CSV of all of them. */
function ListHead({ filter, state, total }: { filter: Filter; state: JobsState; total: number }) {
  const hidden = Object.entries(filterQuery(filter)).flatMap(([key, value]) =>
    [value ?? []].flat().map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />));
  return <div className={s.listHead}>
    <b>{number(total)} <span>{total === 1 ? 'job' : 'jobs'}</span></b>
    <Form key={state.sort} action={JOBS_PATH} scroll={false} prefetch={false}>
      {hidden}
      <AutoSelect name="sort" label="Order" defaultValue={state.sort} options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }]} />
      <noscript><button className="quiet">Apply</button></noscript>
    </Form>
    <a className="button quiet" href={url(`${JOBS_PATH}/export`, { ...filterQuery(filter), ...jobsQuery({ sort: state.sort }) })} download title="Download every matching job as CSV">
      <Icon name="download" size={15} />CSV</a>
  </div>;
}

const remoteLabels: Record<string, string> = { hybrid: 'Hybrid', remote: 'Remote' };

function Card({ row }: { row: JobRow }) {
  return <>
    <span className={s.title}>{row.title}</span>
    <span className={s.date}>{row.firstSeenDate && 'first seen '}{shortDate(row.created)}</span>
    <span className={s.meta}>{row.company}{row.cantons.length > 0 && <> · {row.cantons.join(', ')}</>}</span>
    <span className={s.tags}>
      <span className={s.tag}>{row.roleFamily}</span>
      {row.level && <span className={s.tag}>{levelLabels[row.level]}</span>}
      {row.entry && <span className={s.tag} data-kind="entry"><i aria-hidden="true" />Open to beginners</span>}
      {row.languages.length > 0 && <span className={s.tag}>{row.languages.join(' + ')}</span>}
      {row.remote && remoteLabels[row.remote] && <span className={s.tag}>{remoteLabels[row.remote]}</span>}
      {row.agency && <span className={s.tag}>Agency</span>}
      {row.stale && <span className={s.tag} data-kind="stale"><i aria-hidden="true" />Stale</span>}
    </span>
  </>;
}

function Pager({ list, filter, state }: { list: JobList; filter: Filter; state: JobsState }) {
  if (!list.total) return null;
  const href = (page: number) => url(JOBS_PATH, { ...filterQuery(filter), ...jobsQuery({ sort: state.sort, page }) });
  return <div className={s.pager}>
    <span>{number(list.first)}–{number(list.first + list.rows.length - 1)} of {number(list.total)}</span>
    {list.pages > 1 && <nav aria-label="Pages">
      {list.page > 1 ? <Link className="button quiet" href={href(list.page - 1)} prefetch={false}>Previous</Link> : <span aria-disabled="true">Previous</span>}
      {list.page < list.pages ? <Link className="button quiet" href={href(list.page + 1)} prefetch={false}>Next<Icon name="arrow" size={14} className="go" /></Link>
        : <span aria-disabled="true">Next</span>}
    </nav>}
  </div>;
}

/** "28 Nov", with the year when it is not this year. */
function shortDate(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  const thisYear = day.getUTCFullYear() === new Date().getUTCFullYear();
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: thisYear ? undefined : 'numeric', timeZone: 'UTC' }).format(day);
}
