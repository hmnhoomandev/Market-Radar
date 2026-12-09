import Link from 'next/link';
import s from './builder.module.css';
import { AutoSelect, CopyLink } from '../../components/controls';
import { Bars, GroupedBars, GroupTable, HeatMap, TrendChart, TrendTable } from './charts';
import { currentDataset } from '../../../lib/data/dataset';
import { number } from '../../../lib/format';
import { url, type Query } from '../../../lib/query';
import { readFilter, filterQuery, type Filter } from '../../../lib/metrics/filter';
import { filterChips, filterHref, type Chip, type FilterChange } from '../../../lib/metrics/explorer';
import {
  BUILDER_PATH, builderQuery, builderTable, builderTrend, dimensionKeys, dimensions, readBuilderState, TREND_SERIES,
  type BuilderState, type BuilderTable, type BuilderTrend, type BuilderView,
} from '../../../lib/metrics/builder';
import { metricSource, type Source } from '../../../lib/metrics';
import { JOBS_PATH } from '../../../lib/metrics/jobs';
import { SourceLine } from '../panels';

/** Ready-made questions: each is only a URL, so the result can be changed further from the controls. */
const quickQuestions: { label: string; query: Query }[] = [
  { label: 'Which roles, in which canton?', query: { x: 'role', by: 'canton', view: 'heat' } },
  { label: 'What skills do beginner jobs ask for?', query: { x: 'skill', view: 'bars', entry: '1' } },
  { label: 'Which languages per canton?', query: { x: 'canton', by: 'lang', view: 'heat', count: 'share' } },
  { label: 'How does demand per role change?', query: { x: 'role', view: 'trend' } },
  { label: 'Who hires data people?', query: { x: 'company', view: 'bars', role: ['rf:data-analyst-bi', 'rf:data-engineer', 'rf:data-scientist-ai'] } },
  { label: 'Which tools do cloud jobs need?', query: { x: 'tool', view: 'bars', role: 'rf:cloud-devops-engineer' } },
];

const viewLabels: Record<BuilderView, { label: string; icon: string }> = {
  bars: { label: 'Bars', icon: '▤' }, heat: { label: 'Heat map', icon: '▦' }, trend: { label: 'Trend', icon: '⌇' }, table: { label: 'Table', icon: '☰' },
};

export default async function Builder({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { kind, db } = await currentDataset();
  const state = readBuilderState(query);
  if (!db) return <>
    <Head />
    <section className="panel"><h2>{kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}</h2>
      <p>The data for the builder could not be opened on this server.</p></section>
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
        <section className={s.card} aria-label="Result">
          <div className={s.cardHead}>
            <div>
              <h2>{title(state)}</h2>
              <p>{subtitle(state, table, trend)}</p>
            </div>
            <div className={s.actions}>
              <Link className="button quiet" href={url(JOBS_PATH, filterQuery(filter))} prefetch={false}>Show the jobs</Link>
              <a className="button quiet" href={exportHref} download>Download CSV</a>
              <CopyLink />
            </div>
          </div>
          <Result state={state} filter={filter} table={table} trend={trend} />
          <footer className={s.foot}>
            <SourceLine source={source} base={table?.total ?? trend?.totals.reduce((sum, n) => sum + n, 0)} />
            <HowWeCount state={state} source={source} />
          </footer>
        </section>
        {state.view !== 'table' && <section className={s.card} aria-label="Table">
          <div className={s.cardHead}><div><h2>Table</h2><p>{table ? 'Largest groups first. Every row opens its jobs.' : 'Jobs per month for each line.'}</p></div></div>
          {table ? <GroupTable table={table} filter={filter} limit={25} /> : trend && <TrendTable trend={trend} />}
        </section>}
      </div>
    </div>
  </>;
}

function Head() {
  return <div className="page-head"><div><h1>Builder<span>.</span></h1>
    <p>Ask your own question: choose what to compare and how to show it. Every number opens the jobs behind it.</p></div></div>;
}

function title(state: BuilderState) {
  const x = dimensions[state.x].label;
  if (state.view === 'trend') return state.x === 'month' ? (state.by ? `${dimensions[state.by].label} per month` : 'Jobs per month') : `${x} per month`;
  return state.by ? `${x} × ${dimensions[state.by].label.toLowerCase()}` : x;
}

function subtitle(state: BuilderState, table: BuilderTable | null, trend: BuilderTrend | null) {
  if (trend) {
    const lines = trend.dimension ? `The ${trend.series.length} largest ${dimensions[trend.dimension].plural}${trend.more ? ` (of ${trend.series.length + trend.more})` : ''}` : 'All jobs in the selection';
    return `${lines}, per month created, over the complete months. ${state.count === 'share' ? 'Share of each month\'s jobs.' : 'Hover a point for its numbers.'}`;
  }
  if (!table) return '';
  const total = `${number(table.total)} jobs in this selection.`;
  const plural = dimensions[table.x].plural;
  if (state.view === 'table') return `${total} Every group, largest first.`;
  if (!state.by) return `${total} ${table.rows.length > 20 && state.view === 'bars' ? `The 20 largest of ${number(table.rows.length)} ${plural}. ` : ''}Click a bar to see its jobs.`;
  if (state.view === 'heat') return `${total} The largest ${plural} and ${dimensions[state.by].plural}; darker = ${state.count === 'share' ? 'a larger share of the row' : 'more jobs'}. Click a cell to see its jobs.`;
  return `${total} Per ${dimensions[table.x].label.toLowerCase()}, the ${Math.min(TREND_SERIES, table.columns.length)} largest ${dimensions[state.by].plural}. Click a bar to see its jobs.`;
}

function Result({ state, filter, table, trend }: { state: BuilderState; filter: Filter; table: BuilderTable | null; trend: BuilderTrend | null }) {
  const share = state.count === 'share';
  if (trend) return trend.months.length ? <TrendChart trend={trend} share={share} /> : <p className={s.empty}>No complete months in this period.</p>;
  if (!table) return null;
  if (!table.total) return <p className={s.empty}>No jobs match these filters. Remove a filter to see more.</p>;
  if (state.view === 'table') return <GroupTable table={table} filter={filter} />;
  if (state.view === 'heat') return table.by ? <HeatMap table={table} filter={filter} share={share} />
    : <p className={s.empty}>A heat map needs two dimensions: choose one under “Split by”.</p>;
  return table.by ? <GroupedBars table={table} filter={filter} share={share} /> : <Bars table={table} filter={filter} share={share} />;
}

function HowWeCount({ state, source }: { state: BuilderState; source: Source }) {
  const multi = [state.x, state.by].filter((key): key is NonNullable<typeof key> => Boolean(key)).filter(key => dimensions[key].multi);
  const notes = [
    multi.length ? `A job with several ${multi.map(key => dimensions[key].plural).join(' or ')} counts in each, so groups can add up to more than the total.` : null,
    state.view === 'trend' || state.x === 'month' || state.by === 'month'
      ? 'Months are creation months of postings still online on the as-of date, so older months hold fewer jobs; this is the age of current postings, not demand over time.' : null,
    state.count === 'share' && state.view !== 'trend' ? (state.by ? 'Share of row: the jobs in the cell divided by all jobs of its row.' : 'Share of jobs: the jobs in the group divided by all jobs in the selection.') : null,
    source.source === 'demo' ? 'Demo data: invented postings, not the Swiss market.' : null,
  ].filter(Boolean);
  return notes.length ? <p><b>How we count:</b> {notes.join(' ')}</p> : null;
}

type Choice = { value: string; label: string };

function Controls({ state, filter, chips, href, choices }: {
  state: BuilderState; filter: Filter; chips: Chip[]; href: (change?: FilterChange, changes?: Partial<BuilderState>) => string;
  choices: { canton: Choice[]; role: Choice[] };
}) {
  const hidden = (keep: Query) => Object.entries(keep).flatMap(([key, value]) =>
    [value ?? []].flat().map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />));
  const options = dimensionKeys.map(key => ({ value: key, label: dimensions[key].label }));
  const shareLabel = state.view === 'trend' ? 'Share of month' : state.by ? 'Share of row' : 'Share of jobs';
  return <aside className={s.controls} aria-label="Question">
    {/* Keyed by the question, so the uncontrolled selects show the new values after a client-side navigation. */}
    <form key={`${state.x}|${state.by}`} action={BUILDER_PATH} className={s.form}>
      {hidden({ ...filterQuery(filter), view: state.view, count: state.count === 'share' ? 'share' : undefined })}
      <label className={s.step}><span><i>1</i>Compare</span>
        <AutoSelect name="x" label="Compare" defaultValue={state.x} options={options} /></label>
      <label className={s.step}><span><i>2</i>Split by <small>(optional)</small></span>
        <AutoSelect name="by" label="Split by" defaultValue={state.by ?? ''} options={[{ value: '', label: 'Nothing' }, ...options.filter(option => option.value !== state.x)]} /></label>
      <noscript><button className="quiet">Apply</button></noscript>
    </form>
    <div className={s.step}><span><i>3</i>Show as</span>
      <div className={s.views}>
        {(Object.keys(viewLabels) as BuilderView[]).map(view => <Link key={view} href={href(undefined, { view })} prefetch={false}
          aria-current={state.view === view ? 'true' : undefined} title={view === 'heat' && !state.by ? 'Needs a split: choose one under “Split by”' : undefined}>
          <span aria-hidden="true">{viewLabels[view].icon}</span>{viewLabels[view].label}</Link>)}
      </div>
    </div>
    <div className={s.step}><span><i>4</i>Count</span>
      <div className={s.segment}>
        <Link href={href(undefined, { count: 'jobs' })} prefetch={false} aria-current={state.count === 'jobs' ? 'true' : undefined}>Jobs</Link>
        <Link href={href(undefined, { count: 'share' })} prefetch={false} aria-current={state.count === 'share' ? 'true' : undefined}>{shareLabel}</Link>
      </div>
    </div>
    <div className={s.filters}>
      <span className={s.filtersTitle}>Filters</span>
      <div className={s.chips}>
        {chips.map(chip => <Link key={chip.href + chip.label} href={chip.href} prefetch={false} className={s.chip} aria-label={`Remove filter ${chip.group}: ${chip.label}`}>
          <small>{chip.group}</small>{chip.label}<i aria-hidden="true">✕</i></Link>)}
        {filter.entry && <Link href={href(next => { next.entry = false; })} prefetch={false} className={s.chip}>Open to beginners<i aria-hidden="true">✕</i></Link>}
        {filter.excludeAgencies && <Link href={href(next => { next.excludeAgencies = false; })} prefetch={false} className={s.chip}>Direct employers<i aria-hidden="true">✕</i></Link>}
        {filter.excludeStale && <Link href={href(next => { next.excludeStale = false; })} prefetch={false} className={s.chip}>No stale postings<i aria-hidden="true">✕</i></Link>}
        {!chips.length && !filter.entry && !filter.excludeAgencies && !filter.excludeStale && <span className={s.none}>None: every IT job counts.</span>}
      </div>
      <div className={s.toggles}>
        {!filter.entry && <Link href={href(next => { next.entry = true; })} prefetch={false}>+ Open to beginners</Link>}
        {!filter.excludeAgencies && <Link href={href(next => { next.excludeAgencies = true; })} prefetch={false}>+ Direct employers only</Link>}
        {!filter.excludeStale && <Link href={href(next => { next.excludeStale = true; })} prefetch={false}>+ Hide stale postings</Link>}
      </div>
      <div className={s.add}>
        {(['canton', 'role'] as const).map(key => <form key={`${key}|${filter[key].join('+')}`} action={BUILDER_PATH}>
          {hidden({ ...filterQuery(filter), ...builderQuery(state) })}
          <AutoSelect name={key} label={key === 'canton' ? 'Add a canton filter' : 'Add a role family filter'} defaultValue=""
            options={[{ value: '', label: key === 'canton' ? '+ Canton' : '+ Role family' }, ...choices[key].filter(choice => !filter[key].includes(choice.value))]} />
        </form>)}
      </div>
      <p className={s.hint}>Same filters as the Overview and the job list; clicks on the Overview set more of them.</p>
    </div>
  </aside>;
}
