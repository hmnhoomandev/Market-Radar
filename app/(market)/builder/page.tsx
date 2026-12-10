import Form from 'next/form';
import Link from 'next/link';
import s from './builder.module.css';
import { AutoSelect, CopyLink } from '../../components/controls';
import { BAR_LIMIT, GroupedBars, GroupTable, HeatMap, RankedBars, TrendChart, TrendTable } from './charts';
import { currentDataset } from '../../../lib/data/dataset';
import { number } from '../../../lib/format';
import { url, type Query } from '../../../lib/query';
import { readFilter, filterQuery, type Filter } from '../../../lib/metrics/filter';
import { clearAll, filterChips, filterHref, type Chip, type FilterChange } from '../../../lib/metrics/explorer';
import { FilterChips, filterFlags } from '../../components/filters';
import { SourceLine } from '../../components/source-line';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { Info } from '../../components/info';
import { Icon, type IconName } from '../../components/icons';
import {
  BUILDER_PATH, builderQuery, builderTable, builderTrend, dimensionKeys, dimensions, readBuilderState, TREND_SERIES,
  type BuilderState, type BuilderTable, type BuilderTrend, type BuilderView,
} from '../../../lib/metrics/builder';
import { metricSource } from '../../../lib/metrics';
import { JOBS_PATH } from '../../../lib/metrics/jobs';

/** Ready-made questions: each is only a URL, so the result can be changed further from the controls. */
const quickQuestions: { label: string; query: Query }[] = [
  { label: 'Which roles, in which canton?', query: { x: 'role', by: 'canton', view: 'heat' } },
  { label: 'What skills do beginner jobs ask for?', query: { x: 'skill', view: 'bars', entry: '1' } },
  { label: 'Which languages per canton?', query: { x: 'canton', by: 'lang', view: 'heat', count: 'share' } },
  { label: 'How does demand per role change?', query: { x: 'role', view: 'trend' } },
  { label: 'Who hires data people?', query: { x: 'company', view: 'bars', role: ['rf:data-analyst-bi', 'rf:data-engineer', 'rf:data-scientist-ai'] } },
  { label: 'Which tools do cloud jobs need?', query: { x: 'tool', view: 'bars', role: 'rf:cloud-devops-engineer' } },
];

const viewLabels: Record<BuilderView, { label: string; icon: IconName }> = {
  bars: { label: 'Bars', icon: 'bars' }, heat: { label: 'Heat map', icon: 'heat' }, trend: { label: 'Trend', icon: 'trend' }, table: { label: 'Table', icon: 'table' },
};

export default async function Builder({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db } = await currentDataset();
  const state = readBuilderState(query);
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
  const choices = {
    canton: (await db.query<{ value: string; label: string }>('SELECT code AS value, label FROM radar_cantons ORDER BY label')).rows,
    role: (await db.query<{ value: string; label: string }>('SELECT id AS value, label_en AS label FROM radar_role_family_catalog WHERE is_it ORDER BY sort')).rows,
  };
  const trendDimension = state.x === 'month' ? state.by : state.x;
  const [table, trend, source] = state.view === 'trend'
    ? [null, await builderTrend(db, filter, trendDimension), await metricSource(db)]
    : [await builderTable(db, filter, state.x, state.by), null, await metricSource(db)];
  const currentQuery = url(BUILDER_PATH, { ...filterQuery(filter), ...builderQuery(state) });
  const exportHref = url(`${BUILDER_PATH}/export`, { ...filterQuery(filter), ...builderQuery(state) });
  const hasData = table ? table.total > 0 : Boolean(trend?.totals.some(count => count > 0));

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
      <Controls state={state} filter={filter} chips={chips} href={href} choices={choices} />
      <div className={s.results}>
        <Panel className={s.result} title={title(state)} info={[explain(state, table, trend), ...howWeCount(state)]}
          tools={<>
            <Link className="button quiet" href={url(JOBS_PATH, filterQuery(filter))} prefetch={false}>Show jobs<Icon name="arrow" size={15} className="go" /></Link>
            <a className="button quiet" href={exportHref} download><Icon name="download" size={15} />CSV</a>
            <CopyLink />
          </>}
          source={<SourceLine source={source} base={table?.total ?? trend?.totals.reduce((sum, n) => sum + n, 0)} extra={sourceExtra(state, table, trend)} />}>
          <Result state={state} filter={filter} table={table} trend={trend} />
        </Panel>
        {state.view !== 'table' && hasData && <Panel title="Table" info={table ? 'Largest groups first. Every row opens its jobs.' : 'Jobs per month for each line.'}>
          {table ? <GroupTable table={table} filter={filter} limit={25} /> : trend && <TrendTable trend={trend} />}
        </Panel>}
      </div>
    </div>
  </>;
}

function Head() {
  return <PageHead title="Builder" data
    info="Count jobs by any one or two dimensions, as bars, a heat map, a trend or a table. Every number opens its jobs, and the address holds the whole question, so it can be shared." />;
}

function title(state: BuilderState) {
  const x = dimensions[state.x].label;
  if (state.view === 'trend') return state.x === 'month' ? (state.by ? `${dimensions[state.by].label} per month` : 'Jobs per month') : `${x} per month`;
  return state.by ? `${x} × ${dimensions[state.by].label.toLowerCase()}` : x;
}

/** What the chart shows and how to use it: the panel's ⓘ. */
function explain(state: BuilderState, table: BuilderTable | null, trend: BuilderTrend | null) {
  if (trend) {
    const lines = trend.dimension ? `The ${trend.series.length} largest ${dimensions[trend.dimension].plural}${trend.more ? ` (of ${trend.series.length + trend.more})` : ''}` : 'All jobs in the selection';
    return `${lines}, per month created, over the complete months. ${state.count === 'share' ? 'Share of each month\'s jobs. ' : ''}Hover a month for its numbers.`;
  }
  if (!table) return '';
  const plural = dimensions[table.x].plural;
  if (state.view === 'table') return 'Every group, largest first. Every row opens its jobs.';
  if (!state.by) return `Share of all jobs in the selection and number of jobs per ${dimensions[table.x].label.toLowerCase()}. Click a row to see its jobs.`;
  if (state.view === 'heat') return `The largest ${plural} and ${dimensions[state.by].plural}; darker = ${state.count === 'share' ? 'a larger share of the row' : 'more jobs'}. Click a cell to see its jobs.`;
  return `Per ${dimensions[table.x].label.toLowerCase()}, the ${Math.min(TREND_SERIES, table.columns.length)} largest ${dimensions[state.by].plural}. Click a bar to see its jobs.`;
}

/** The counting rules that apply to this question, also in the ⓘ. */
function howWeCount(state: BuilderState) {
  const multi = [state.x, state.by].filter((key): key is NonNullable<typeof key> => Boolean(key)).filter(key => dimensions[key].multi);
  return [
    multi.length ? `A job with several ${multi.map(key => dimensions[key].plural).join(' or ')} counts in each, so groups can add up to more than the total.` : null,
    state.view === 'trend' || state.x === 'month' || state.by === 'month'
      ? 'Months are creation months of postings still online on the as-of date, so older months hold fewer jobs; this is the age of current postings, not demand over time.' : null,
    state.count === 'share' && state.view !== 'trend' && state.by ? 'Share of row: the jobs in the cell divided by all jobs of its row.' : null,
  ].filter((note): note is string => Boolean(note));
}

/** How much of the answer the chart shows, when it is not all of it. */
function sourceExtra(state: BuilderState, table: BuilderTable | null, trend: BuilderTrend | null) {
  if (trend?.more) return `the ${trend.series.length} largest of ${number(trend.series.length + trend.more)} ${dimensions[trend.dimension!].plural}`;
  if (table && state.view === 'bars' && !state.by && table.rows.length > BAR_LIMIT) return `the ${BAR_LIMIT} largest of ${number(table.rows.length)} ${dimensions[table.x].plural}; the CSV has all`;
  return undefined;
}

function Result({ state, filter, table, trend }: { state: BuilderState; filter: Filter; table: BuilderTable | null; trend: BuilderTrend | null }) {
  const share = state.count === 'share';
  const none = <p className="empty">No jobs match these filters. Remove a filter to see more.</p>;
  if (trend) return !trend.months.length ? <p className="empty">No complete months in this period.</p>
    : trend.totals.some(count => count > 0) ? <TrendChart trend={trend} share={share} /> : none;
  if (!table) return null;
  if (!table.total) return none;
  if (state.view === 'table') return <GroupTable table={table} filter={filter} />;
  if (state.view === 'heat') return table.by ? <HeatMap table={table} filter={filter} share={share} />
    : <p className="empty">A heat map needs two dimensions: choose one under “Split by”.</p>;
  return table.by ? <GroupedBars table={table} filter={filter} share={share} /> : <RankedBars table={table} filter={filter} />;
}

type Choice = { value: string; label: string };

function Controls({ state, filter, chips, href, choices }: {
  state: BuilderState; filter: Filter; chips: Chip[]; href: (change?: FilterChange, changes?: Partial<BuilderState>) => string;
  choices: { canton: Choice[]; role: Choice[] };
}) {
  const hidden = (keep: Query) => Object.entries(keep).flatMap(([key, value]) =>
    [value ?? []].flat().map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />));
  const options = dimensionKeys.map(key => ({ value: key, label: dimensions[key].label }));
  const shareLabel = state.view === 'trend' ? 'Share of month' : 'Share of row';
  // Plain bars and the table show both jobs and shares, so "Count" only matters for a split or a trend.
  const counts = state.view === 'trend' || (Boolean(state.by) && state.view !== 'table');
  return <aside className={s.controls} aria-label="Question">
    {/* Keyed by the question, so the uncontrolled selects show the new values after a client-side navigation. */}
    <Form key={`${state.x}|${state.by}`} action={BUILDER_PATH} className={s.form} scroll={false} prefetch={false}>
      {hidden({ ...filterQuery(filter), view: state.view, count: state.count === 'share' ? 'share' : undefined })}
      <label className={s.step}><span><i>1</i>Compare</span>
        <AutoSelect name="x" label="Compare" defaultValue={state.x} options={options} /></label>
      <label className={s.step}><span><i>2</i>Split by <small>optional</small></span>
        <AutoSelect name="by" label="Split by" defaultValue={state.by ?? ''} options={[{ value: '', label: 'Nothing' }, ...options.filter(option => option.value !== state.x)]} /></label>
      <noscript><button className="quiet">Apply</button></noscript>
    </Form>
    <div className={s.step}><span><i>3</i>Show as</span>
      <nav className={s.views} aria-label="Show as">
        {(Object.keys(viewLabels) as BuilderView[]).map(view => <Link key={view} href={href(undefined, { view })} prefetch={false}
          aria-current={state.view === view ? 'true' : undefined} title={view === 'heat' && !state.by ? 'Needs a split: choose one under “Split by”' : undefined}>
          <Icon name={viewLabels[view].icon} size={17} />{viewLabels[view].label}</Link>)}
      </nav>
    </div>
    {counts && <div className={s.step}><span><i>4</i>Count</span>
      <nav className={`segmented ${s.wide}`} aria-label="Count">
        <Link href={href(undefined, { count: 'jobs' })} prefetch={false} aria-current={state.count === 'jobs' ? 'true' : undefined}>Jobs</Link>
        <Link href={href(undefined, { count: 'share' })} prefetch={false} aria-current={state.count === 'share' ? 'true' : undefined}>{shareLabel}</Link>
      </nav>
    </div>}
    <div className={s.filters}>
      <span className={s.filtersTitle}>Filters
        <Info label="About the filters">The same filters as the Overview and the job list: clicks on the Overview set more of them.</Info></span>
      <FilterChips chips={chips} flags={filterFlags(filter, change => href(change))} clearHref={href(clearAll)} empty="None: every IT job counts." />
      <div className={s.add}>
        {(['canton', 'role'] as const).map(key => <Form key={`${key}|${filter[key].join('+')}`} action={BUILDER_PATH} scroll={false} prefetch={false}>
          {hidden({ ...filterQuery(filter), ...builderQuery(state) })}
          <AutoSelect name={key} label={key === 'canton' ? 'Add a canton filter' : 'Add a role family filter'} defaultValue=""
            options={[{ value: '', label: key === 'canton' ? '+ Canton' : '+ Role family' }, ...choices[key].filter(choice => !filter[key].includes(choice.value))]} />
        </Form>)}
      </div>
    </div>
  </aside>;
}
