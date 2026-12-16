import Form from 'next/form';
import Link from 'next/link';
import s from './builder.module.css';
import { AutoSelect, CopyLink } from '../../components/controls';
import { jobLists, BAR_LIMIT, BuilderMap, GroupedBars, GroupTable, HeatMap, ProfileChart, RankedBars, StackedBars, TrendChart, TrendTable } from './charts';
import { currentDataset } from '../../../lib/data/dataset';
import { number } from '../../../lib/format';
import { url, type Query } from '../../../lib/query';
import { readFilter, filterQuery, type Filter } from '../../../lib/metrics/filter';
import { clearAll, filterChips, filterHref, filterOptions, selectionLabel, type Chip, type FilterChange, type FilterOptions } from '../../../lib/metrics/explorer';
import { AddFilters, FilterChips, filterFlags, HiddenQuery } from '../../components/filters';
import { SourceLine } from '../../components/source-line';
import { PageHead } from '../../components/page-head';
import { SaveReport } from '../../components/save-report';
import { Panel } from '../../components/panel';
import { Info } from '../../components/info';
import { Icon, type IconName } from '../../components/icons';
import {
  BUILDER_PATH, builderQuery, builderTable, builderTrend, defaultTop, dimensionKeys, dimensions, ordered, readBuilderState, tops, TREND_SERIES,
  type BuilderState, type BuilderTable, type BuilderTrend, type BuilderView,
} from '../../../lib/metrics/builder';
import { metricSource } from '../../../lib/metrics';
import { JOBS_PATH } from '../../../lib/metrics/jobs';

/** Ready-made questions: each is only a URL, so the result can be changed further from the controls. */
const quickQuestions: { label: string; query: Query }[] = [
  { label: 'Which roles, in which canton?', query: { x: 'role', by: 'canton', view: 'heat' } },
  { label: 'What skills do beginner jobs ask for?', query: { x: 'skill', view: 'bars', entry: '1' } },
  { label: 'Skill profile of each role', query: { x: 'role', by: 'category', view: 'profile' } },
  { label: 'Where are the jobs for our learners?', query: { x: 'canton', view: 'map', reach: '1' } },
  { label: 'How open is each role to beginners?', query: { x: 'role', by: 'exp', view: 'stacked' } },
  { label: 'Which programming languages per role?', query: { x: 'role', by: 'plang', view: 'heat', count: 'share' } },
  { label: 'Which languages per canton?', query: { x: 'canton', by: 'lang', view: 'heat', count: 'share' } },
  { label: 'How does demand per role change?', query: { x: 'role', view: 'trend' } },
  { label: 'Who hires data people?', query: { x: 'company', view: 'bars', role: ['rf:data-analyst-bi', 'rf:data-engineer', 'rf:data-scientist-ai'] } },
  { label: 'Which tools do cloud jobs need?', query: { x: 'tool', view: 'bars', role: 'rf:cloud-devops-engineer' } },
];

const viewLabels: Record<BuilderView, { label: string; icon: IconName; needs?: string }> = {
  bars: { label: 'Bars', icon: 'bars' },
  stacked: { label: 'Stacked', icon: 'stacked', needs: 'Needs a split: choose one under “Split by”' },
  heat: { label: 'Heat map', icon: 'heat', needs: 'Needs a split: choose one under “Split by”' },
  profile: { label: 'Profile', icon: 'profile' },
  map: { label: 'Map', icon: 'map', needs: 'Shows cantons: choose Canton under “Compare”' },
  trend: { label: 'Trend', icon: 'trend' },
  table: { label: 'Table', icon: 'table' },
};

export default async function Builder({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db, staff } = await currentDataset();
  const state = readBuilderState(query);
  jobLists().open = Boolean(staff);
  if (!db) return <>
    <Head />
    <Panel title={kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}>
      <p className="empty">The data for the builder could not be opened on this server.</p>
    </Panel>
  </>;
  const filter = await readFilter(db, query);
  const href = (change: FilterChange = () => {}, changes: Partial<BuilderState> = {}) =>
    filterHref(BUILDER_PATH, filter, change, builderQuery({ ...state, ...changes }));
  const chips = await filterChips(db, filter, change => href(change));
  const options = await filterOptions(db);
  const trendDimension = state.x === 'month' ? state.by : state.x;
  const [table, trend, source] = state.view === 'trend'
    ? [null, await builderTrend(db, filter, trendDimension), await metricSource(db)]
    : [await builderTable(db, filter, state.x, state.by), null, await metricSource(db)];
  const currentQuery = url(BUILDER_PATH, { ...filterQuery(filter), ...builderQuery(state) });
  const exportHref = url(`${BUILDER_PATH}/export`, { ...filterQuery(filter), ...builderQuery(state) });
  const hasData = table ? table.total > 0 : Boolean(trend?.totals.some(count => count > 0));
  const suggested = `${title(state)} · ${await selectionLabel(db, filter)}`;

  return <>
    <Head />
    <nav className={s.quick} aria-label="Quick questions">
      <span>Quick questions</span>
      {quickQuestions.map(question => {
        const target = url(BUILDER_PATH, question.query);
        return <Link key={question.label} href={target} prefetch={false} aria-current={target === currentQuery ? 'true' : undefined}>{question.label}</Link>;
      })}
    </nav>
    <div className={s.layout}>
      <Controls state={state} filter={filter} chips={chips} href={href} options={options} />
      <div className={s.results}>
        <Panel className={s.result} radar="result" title={title(state)} info={[staff ? explain(state, table, trend) : explain(state, table, trend).replace(toJobs, ''), ...howWeCount(state)]}
          tools={<>
            {staff && <Link className="button quiet" href={url(JOBS_PATH, filterQuery(filter))} prefetch={false}>Show jobs<Icon name="arrow" size={15} className="go" /></Link>}
            <a className="button quiet" href={exportHref} download><Icon name="download" size={15} />CSV</a>
            <CopyLink />
            <SaveReport path={currentQuery} suggested={suggested} team={Boolean(staff)} />
          </>}
          source={<SourceLine source={source} base={table?.total ?? trend?.totals.reduce((sum, n) => sum + n, 0)} extra={sourceExtra(state, table, trend)} />}>
          <Result state={state} filter={filter} table={table} trend={trend} href={href} />
        </Panel>
        {state.view !== 'table' && hasData && <Panel title="Table" radar="table" info={table ? `Largest groups first.${staff ? ' Every row opens its jobs.' : ''}` : 'Jobs per month for each line.'}>
          {table ? <GroupTable table={table} filter={filter} limit={25} sort={state.sort} /> : trend && <TrendTable trend={trend} />}
        </Panel>}
      </div>
    </div>
  </>;
}

function Head() {
  return <PageHead title="Builder" data
    info="Count jobs by any one or two dimensions, as bars, 100% bars, a heat map, a profile (radar), a map, a trend or a table. The address holds the whole question, so it can be shared." />;
}

function title(state: BuilderState) {
  const x = dimensions[state.x].label;
  if (state.view === 'trend') return state.x === 'month' ? (state.by ? `${dimensions[state.by].label} per month` : 'Jobs per month') : `${x} per month`;
  return state.by ? `${x} × ${dimensions[state.by].label.toLowerCase()}` : x;
}

/** The sentences about opening jobs, which guests are not told. */
const toJobs = / (Click [^.]*jobs|Every row opens its jobs)\./;

/** What the chart shows and how to use it: the panel's ⓘ. */
function explain(state: BuilderState, table: BuilderTable | null, trend: BuilderTrend | null) {
  if (trend) {
    const lines = trend.dimension ? `The ${trend.series.length} largest ${dimensions[trend.dimension].plural}${trend.more ? ` (of ${trend.series.length + trend.more})` : ''}` : 'All jobs in the selection';
    return `${lines}, per month created, over the complete months. ${state.count === 'share' ? 'Share of each month\'s jobs. ' : ''}Hover a month for its numbers.`;
  }
  if (!table) return '';
  const plural = dimensions[table.x].plural;
  if (state.view === 'table') return 'Every group, largest first. Every row opens its jobs.';
  if (state.view === 'map') return 'Jobs per canton; darker means more jobs. Click a canton to see its jobs.';
  if (state.view === 'profile') return state.by
    ? `For the ${Math.min(4, table.rows.length)} largest ${plural}, the share of their jobs in each of the largest ${dimensions[state.by].plural}: one axis per ${dimensions[state.by].label.toLowerCase()}. To compare other ${plural}, filter them.`
    : `The share of all jobs in the selection per ${dimensions[table.x].label.toLowerCase()}, one axis each. Add a split to compare up to four ${plural}.`;
  if (!state.by) return `Share of all jobs in the selection and number of jobs per ${dimensions[table.x].label.toLowerCase()}. Click a row to see its jobs.`;
  if (state.view === 'stacked') return `Each ${dimensions[table.x].label.toLowerCase()}'s mix of the six largest ${dimensions[state.by].plural}; the rest is “Other”. Click a segment to see its jobs.`;
  if (state.view === 'heat') return `The largest ${plural} and ${dimensions[state.by].plural}; darker = ${state.count === 'share' ? 'a larger share of the row' : state.count === 'column' ? 'a larger share of the column' : 'more jobs'}. Click a cell to see its jobs.`;
  return `Per ${dimensions[table.x].label.toLowerCase()}, the ${Math.min(TREND_SERIES, table.columns.length)} largest ${dimensions[state.by].plural}. Click a bar to see its jobs.`;
}

/** The counting rules that apply to this question, also in the ⓘ. */
function howWeCount(state: BuilderState) {
  const multi = [state.x, state.by].filter((key): key is NonNullable<typeof key> => Boolean(key)).filter(key => dimensions[key].multi);
  return [
    multi.length ? `A job with several ${multi.map(key => dimensions[key].plural).join(' or ')} counts in each, so groups can add up to more than the total.` : null,
    state.view === 'trend' || state.x === 'month' || state.by === 'month'
      ? 'Months are creation months of postings still online on the as-of date, so older months hold fewer jobs; this is the age of current postings, not demand over time.' : null,
    state.count === 'share' && ['heat', 'bars'].includes(state.view) && state.by ? 'Share of row: the jobs in the cell divided by all jobs of its row.' : null,
    state.count === 'column' && ['heat', 'bars'].includes(state.view) && state.by ? 'Share of column: the jobs in the cell divided by all jobs of its column.' : null,
    state.view === 'stacked' && state.by && dimensions[state.by].multi ? `A job with several ${dimensions[state.by].plural} counts in each, so a bar shows the mix of ${dimensions[state.by].plural} named in the row's jobs.` : null,
  ].filter((note): note is string => Boolean(note));
}

/** How much of the answer the chart shows, when it is not all of it. */
function sourceExtra(state: BuilderState, table: BuilderTable | null, trend: BuilderTrend | null) {
  if (trend?.more) return `the ${trend.series.length} largest of ${number(trend.series.length + trend.more)} ${dimensions[trend.dimension!].plural}`;
  if (!table || state.view === 'table' || state.view === 'map') return undefined;
  const top = Math.min(state.top ?? defaultTop(state.view), state.view === 'bars' ? BAR_LIMIT : 50);
  if (state.view === 'profile' && state.by) {
    const series = Math.min(4, table.rows.filter(row => !row.other).length);
    const axes = Math.min(top, 12, table.columns.filter(column => !column.other).length);
    return `the ${series} largest of ${number(table.rows.length)} ${dimensions[table.x].plural} on ${axes} of ${number(table.columns.length)} ${dimensions[state.by].plural}`;
  }
  if (state.view === 'profile' && table.rows.length > Math.min(top, 12)) return `${Math.min(top, 12)} of ${number(table.rows.length)} ${dimensions[table.x].plural}`;
  if (table.rows.length > top) return `the ${top} largest of ${number(table.rows.length)} ${dimensions[table.x].plural}; the CSV has all`;
  return undefined;
}

function Result({ state, filter, table, trend, href }: {
  state: BuilderState; filter: Filter; table: BuilderTable | null; trend: BuilderTrend | null; href: (change?: FilterChange, changes?: Partial<BuilderState>) => string;
}) {
  const none = <p className="empty">No jobs match these filters. Remove a filter to see more.</p>;
  if (trend) return !trend.months.length ? <p className="empty">No complete months in this period.</p>
    : trend.totals.some(count => count > 0) ? <TrendChart trend={trend} share={state.count !== 'jobs'} /> : none;
  if (!table) return null;
  if (!table.total) return none;
  const top = state.top ?? defaultTop(state.view);
  const options = { table, filter, top, sort: state.sort };
  const needsSplit = (what: string) => <p className="empty">{what} needs two dimensions: choose one under “Split by”.</p>;
  switch (state.view) {
    case 'table': return <GroupTable table={table} filter={filter} sort={state.sort} />;
    case 'heat': return table.by ? <HeatMap {...options} count={state.count} /> : needsSplit('A heat map');
    case 'stacked': return table.by ? <StackedBars {...options} /> : needsSplit('A 100% bar');
    case 'profile': return <ProfileChart table={table} top={top} sort={state.sort} />;
    case 'map': return table.x === 'canton' ? <BuilderMap table={table} filter={filter} />
      : <p className="empty">The map shows cantons. <Link className="text-link" href={href(undefined, { x: 'canton', by: null })} prefetch={false}>Compare by canton</Link> to see it.</p>;
    default: return table.by ? <GroupedBars {...options} count={state.count} /> : <RankedBars {...options} />;
  }
}

function Controls({ state, filter, chips, href, options: choices }: {
  state: BuilderState; filter: Filter; chips: Chip[]; href: (change?: FilterChange, changes?: Partial<BuilderState>) => string;
  options: FilterOptions;
}) {
  const hidden = (keep: Query) => <HiddenQuery query={keep} />;
  const months = [{ value: '', label: 'Any month' }, ...choices.month];
  const options = dimensionKeys.map(key => ({ value: key, label: dimensions[key].label }));
  // Plain bars and the table show both jobs and shares, 100% bars and profiles always shares, so "Count" only
  // matters for a trend, or for grouped bars and the heat map with a split.
  const counts = state.view === 'trend' || (Boolean(state.by) && (state.view === 'bars' || state.view === 'heat'));
  const countOptions: { value: BuilderState['count']; label: string }[] = state.view === 'trend'
    ? [{ value: 'jobs', label: 'Jobs' }, { value: 'share', label: 'Share of month' }]
    : [{ value: 'jobs', label: 'Jobs' }, { value: 'share', label: 'Share of row' }, { value: 'column', label: 'Share of column' }];
  const current = state.view === 'trend' && state.count === 'column' ? 'share' : state.count;
  // How many groups, and in which order, for every view that ranks groups.
  const ranks = !['trend', 'map'].includes(state.view);
  const top = state.top ?? defaultTop(state.view);
  const sortable = ranks && !ordered(state.view === 'profile' && state.by ? state.by : state.x);
  return <aside className={s.controls} aria-label="Question">
    {/* Keyed by the question, so the uncontrolled selects show the new values after a client-side navigation. */}
    <Form key={`${state.x}|${state.by}`} action={BUILDER_PATH} className={s.form} scroll={false} prefetch={false}>
      {hidden({ ...filterQuery(filter), ...builderQuery(state), x: undefined, by: undefined })}
      <label className={s.step}><span><i>1</i>Compare</span>
        <AutoSelect name="x" label="Compare" defaultValue={state.x} options={options} /></label>
      <label className={s.step}><span><i>2</i>Split by <small>optional</small></span>
        <AutoSelect name="by" label="Split by" defaultValue={state.by ?? ''} options={[{ value: '', label: 'Nothing' }, ...options.filter(option => option.value !== state.x)]} /></label>
      <noscript><button className="quiet">Apply</button></noscript>
    </Form>
    <div className={s.step}><span><i>3</i>Show as</span>
      <nav className={s.views} aria-label="Show as">
        {(Object.keys(viewLabels) as BuilderView[]).map(view => {
          const unmet = view === 'map' ? state.x !== 'canton' : (view === 'heat' || view === 'stacked') && !state.by;
          return <Link key={view} href={href(undefined, { view })} prefetch={false} data-unmet={String(unmet)}
            aria-current={state.view === view ? 'true' : undefined} title={unmet ? viewLabels[view].needs : undefined}>
            <Icon name={viewLabels[view].icon} size={17} />{viewLabels[view].label}</Link>;
        })}
      </nav>
    </div>
    {counts && <div className={s.step}><span><i>4</i>Count</span>
      <nav className={`segmented ${s.wide}`} aria-label="Count">
        {countOptions.map(option => <Link key={option.value} href={href(undefined, { count: option.value })} prefetch={false}
          aria-current={current === option.value ? 'true' : undefined}>{option.label}</Link>)}
      </nav>
    </div>}
    {ranks && <div className={s.step}><span><i>{counts ? 5 : 4}</i>Show</span>
      <div className={s.showRow}>
        <nav className="segmented" aria-label="How many groups">
          {tops.map(value => <Link key={value} href={href(undefined, { top: value === defaultTop(state.view) ? null : value })} prefetch={false}
            aria-current={top === value ? 'true' : undefined}>Top {value}</Link>)}
        </nav>
        {sortable && <nav className="segmented" aria-label="Order">
          <Link href={href(undefined, { sort: 'jobs' })} prefetch={false} aria-current={state.sort === 'jobs' ? 'true' : undefined} title="Largest first">Most jobs</Link>
          <Link href={href(undefined, { sort: 'name' })} prefetch={false} aria-current={state.sort === 'name' ? 'true' : undefined} title="Alphabetical">A–Z</Link>
        </nav>}
      </div>
    </div>}
    <div className={s.filters}>
      <span className={s.filtersTitle}>Filters
        <Info label="About the filters">The same filters as the Overview and the job list: clicks on the Overview set more of them.</Info></span>
      <FilterChips chips={chips} flags={filterFlags(filter, change => href(change))} clearHref={href(clearAll)} empty="None: every IT job counts." />
      <AddFilters flags={filterFlags(filter, change => href(change))} action={BUILDER_PATH} keep={{ ...filterQuery(filter), ...builderQuery(state) }} filter={filter} options={choices}
        keys={['canton', 'role', 'occ', 'company', 'skill', 'soft', 'lang', 'exp', 'edu', 'level', 'source']} className={s.adders} />
      <Form key={`${filter.from}|${filter.to}`} action={BUILDER_PATH} className={s.period} scroll={false} prefetch={false}>
        {hidden({ ...filterQuery({ ...filter, from: null, to: null }), ...builderQuery(state) })}
        <label><span>Created from</span><AutoSelect name="from" label="Created from" defaultValue={filter.from ?? ''} options={months} /></label>
        <label><span>until</span><AutoSelect name="to" label="Created until" defaultValue={filter.to ?? ''} options={months} /></label>
        <noscript><button className="quiet">Apply</button></noscript>
      </Form>
    </div>
  </aside>;
}
