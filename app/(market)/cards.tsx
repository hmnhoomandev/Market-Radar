import Link from 'next/link';
import s from './overview.module.css';
import { Info } from '../components/info';
import { Icon, type IconName } from '../components/icons';
import { REACH_TITLE } from '../components/filters';
import { number, percent, periodLabel, shortMonth } from '../../lib/format';
import { SNAPSHOT_CAVEAT, narrowNote } from '../../lib/metrics';
import { percentChange, pointChange, type Span } from '../../lib/metrics/insights';
import type { Filter } from '../../lib/metrics/filter';
import { explorerHref, filterHref, techRowHref, toggleHref } from '../../lib/metrics/explorer';
import { BUILDER_PATH } from '../../lib/metrics/builder';
import type { Metrics } from './panels';

// The top of the Overview (docs/insights-plan.md I1, I2, I7): four key figures with their change against the
// period before, then three insight cards. Every filter and every click on a chart changes them.

const linkProps = { scroll: false, prefetch: false } as const;
const shortSpan = (span: Span) => (span.from === span.to ? shortMonth(span.from) : `${shortMonth(span.from)}–${shortMonth(span.to)}`);

/**
 * "▲ 2.1 pp vs Jun–Aug": shares in green or red. Counts stay grey: in a snapshot older months keep only the
 * postings still online, so counts of new postings nearly always rise; shares of each period's own jobs do not.
 */
function Delta({ value, unit, before }: { value: number | null; unit: '%' | 'pp'; before: Span }) {
  if (value === null) return <span className={s.deltaNone}>too few to compare</span>;
  const shown = unit === '%' ? Math.round(value * 100) : Math.round(value * 1000) / 10;
  const direction = shown > 0 ? 'up' : shown < 0 ? 'down' : 'flat';
  return <span className={s.delta} data-dir={direction} data-tone={unit === '%' ? 'count' : 'share'}
    title={unit === '%' ? 'New postings against the period before. Older months hold only postings still online, so this rises in most snapshots.' : undefined}>
    <b>{direction === 'up' ? '▲' : direction === 'down' ? '▼' : '='} {Math.abs(shown)}{unit === '%' ? '%' : ' pp'}</b> {unit === '%' ? 'new ' : ''}vs {shortSpan(before)}
  </span>;
}

/** A line of the monthly counts behind the first figure, without the month in progress. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const width = 84;
  const height = 30;
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => `${((index * width) / (values.length - 1)).toFixed(1)},${(height - 3 - (value / max) * (height - 6)).toFixed(1)}`).join(' ');
  return <svg className={s.spark} viewBox={`0 0 ${width} ${height}`} aria-hidden="true"><polyline points={points} /></svg>;
}

function Kpi({ label, info, value, sub, delta, href, on, children }: {
  label: string; info: React.ReactNode; value: string; sub: string; delta: React.ReactNode; href?: string; on?: boolean; children?: React.ReactNode;
}) {
  return <div className={s.kpi} data-link={String(Boolean(href))} data-on={String(Boolean(on))} data-radar-row={label}>
    <div className={s.kpiLabel}>{href ? <Link href={href} {...linkProps} className={s.kpiLink}>{label}</Link> : label}<Info label={`About “${label}”`}>{info}</Info></div>
    <div className={s.kpiRow}><strong>{value}</strong>{children}</div>
    <small>{sub}</small>
    <small>{delta}</small>
  </div>;
}

export function KeyFigures({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { jobs, employers, entry, reach, periods } = metrics.highlights.data;
  const compared = `${periodLabel(periods.now.from, periods.now.to)} is compared with ${periodLabel(periods.before.from, periods.before.to)}${periods.selected ? ', the period of the same length before the selected one' : ''}.`;
  const { narrow } = metrics.highlights.data;
  const caveat = <><p>{compared} {SNAPSHOT_CAVEAT}</p>{narrow > 0 && <p>{narrowNote(narrow)}</p>}</>;
  return <section className={s.kpis} aria-label="Key figures" data-radar="key-figures">
    <Kpi label="IT jobs" value={number(jobs.total)} sub="in this selection"
      delta={<Delta value={percentChange(jobs.created)} unit="%" before={periods.before} />}
      info={<><p>IT postings that are online and not duplicates; the filters above change this number. The line shows new postings per month.</p>
        <p>The change compares new postings: {number(jobs.created.now)} in {shortSpan(periods.now)}, {number(jobs.created.before)} in {shortSpan(periods.before)}.</p>{caveat}</>}>
      <Sparkline values={metrics.demand.data.months.filter(row => !row.partial).map(row => row.count)} />
    </Kpi>
    <Kpi label="Employers" value={number(employers.total)} sub="hiring directly"
      delta={<Delta value={percentChange(employers.posting)} unit="%" before={periods.before} />}
      info={<><p>Employers that post these jobs themselves. Agencies post for clients they do not name, so they are not counted.</p>
        <p>The change compares employers with new postings: {number(employers.posting.now)} in {shortSpan(periods.now)}, {number(employers.posting.before)} in {shortSpan(periods.before)}.</p>{caveat}</>} />
    <Kpi label="Open to beginners" value={percent(entry.share, entry.base)} sub={`${number(entry.count)} of ${number(entry.base)} jobs`}
      delta={<Delta value={pointChange(entry.change)} unit="pp" before={periods.before} />}
      href={explorerHref(filter, next => { next.entry = !next.entry; })} on={filter.entry}
      info={<><p>{filter.entry ? 'Jobs open to beginners. Click to show all jobs again.' : 'Jobs that say they are open to beginners. Click to show only these.'}</p>
        <p>The change is in percentage points of new postings.</p>{caveat}</>} />
    <Kpi label="For our learners" value={percent(reach.share, reach.base)} sub={`${number(reach.count)} of ${number(reach.base)} jobs`}
      delta={<Delta value={pointChange(reach.change)} unit="pp" before={periods.before} />}
      href={explorerHref(filter, next => { next.reach = !next.reach; })} on={filter.reach}
      info={<><p>{REACH_TITLE}. German asked without a level does not count, because the level cannot be told. {filter.reach ? 'Click to show all jobs again.' : 'Click to show only these.'}</p>
        <p>The change is in percentage points of new postings.</p>{caveat}</>} />
  </section>;
}

function Insight({ icon, title, info, main, href, selected, detail, next, more }: {
  icon: IconName; title: string; info: React.ReactNode; main: string; href?: string; selected?: boolean; detail: React.ReactNode;
  next?: { label: string; href: string; value: string }[];
  /** The fuller answer: a Builder question, or the panel below. */
  more?: { label: string; href: string; title: string };
}) {
  return <article className={s.insight} data-selected={String(Boolean(selected))}>
    <header className={s.insightHead}>
      <span className={s.insightIcon} aria-hidden="true"><Icon name={icon} size={16} /></span>
      <h3>{title}</h3>
      <Info label={`About “${title}”`}>{info}</Info>
      {more && <Link className={s.insightMore} href={more.href} title={more.title} prefetch={false}>{more.label}</Link>}
    </header>
    {href ? <Link className={s.insightMain} href={href} {...linkProps} data-radar-row={main}>{main}<Icon name="arrow" size={16} className={s.insightGo} /></Link>
      : <span className={s.insightMain} data-empty="true" data-radar-row={main}>{main}</span>}
    <p className={s.insightDetail}>{detail}</p>
    {next && next.length > 0 && <p className={s.insightNext}>Next:{' '}
      {next.map((item, index) => <span key={item.href} data-radar-row={item.label}>{index > 0 && ', '}<Link href={item.href} {...linkProps}>{item.label}</Link> <small>{item.value}</small></span>)}</p>}
  </article>;
}

export function InsightCards({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { learn, beginnerEmployers } = metrics.insights.data;
  const { skills, periods, status } = metrics.trends.data;
  const who = filter.reach ? 'jobs for our learners' : 'beginner jobs';
  const [first, ...rest] = learn.rows;
  const learnHref = (id: string) => techRowHref(filter, id, []);
  const rising = skills.rising;
  const compared = `${shortSpan(periods.p1)} vs ${shortSpan(periods.p0)}`;
  const [employer, ...others] = beginnerEmployers.rows;
  // The Builder questions behind two cards, over the same filter; the rising skill points to the panel below.
  const builder = (query: Record<string, string>, change: (next: Filter) => void = () => {}) => filterHref(BUILDER_PATH, filter, change, query);
  const learnMore = builder({ x: 'plang', by: 'entry', view: 'heat', count: 'column' });
  const employersMore = builder({ x: 'company', view: 'bars' }, next => { next.entry = true; next.excludeAgencies = true; });
  return <section className={s.insights} aria-label="Insights" data-radar="insights">
    <Insight icon="learn" title="What to learn"
      info={<><p>The programming language or tool that {who} in this selection ask for most often. The second line compares its share there with its share in all jobs of the selection.</p>
        {filter.skill.length > 0 && <p>Skills already in the filter are left out, so this is what to learn next to them.</p>}
        <p>Click it to filter the page.</p></>}
      main={learn.status === 'too-few' ? `Too few ${who}` : first?.label ?? 'No technology named'}
      href={learn.status === 'ok' && first ? learnHref(first.id) : undefined} selected={Boolean(first && filter.skill.includes(first.id))}
      detail={learn.status === 'too-few' ? `${number(learn.base)} in this selection; at least 10 are needed.`
        : first ? <>In {percent(first.share, learn.base)} of {number(learn.base)} {who}{first.ratio !== null && first.ratio >= 1.05
          ? <> · <b>{first.ratio.toFixed(1)}×</b> as often as in all jobs</> : ' · about as often as in all jobs'}</> : `None of the ${number(learn.base)} ${who} names one.`}
      next={learn.status === 'ok' ? rest.map(row => ({ label: row.label, href: learnHref(row.id), value: percent(row.share, learn.base) })) : []}
      more={{ label: 'Compare', href: learnMore, title: 'In the Builder: programming languages in beginner jobs and in the others' }} />
    <Insight icon="trend" title="Rising skill"
      info={<><p>The skill whose share of new postings grew the most, {periodLabel(periods.p1.from, periods.p1.to)} against {periodLabel(periods.p0.from, periods.p0.to)}, when the change is clear (|z| ≥ 1.96).</p>
        <p>{SNAPSHOT_CAVEAT}</p><p>“What is rising or falling?” below lists more.</p></>}
      main={status !== 'ok' ? 'Too few postings to compare' : rising[0]?.label ?? 'No clear rise'}
      href={status === 'ok' && rising[0] ? toggleHref(filter, 'skill', rising[0].id) : undefined}
      selected={Boolean(rising[0] && filter.skill.includes(rising[0].id))}
      detail={status !== 'ok' ? `At least 30 postings are needed in ${shortSpan(periods.p0)} and in ${shortSpan(periods.p1)}.`
        : rising[0] ? <><b className={s.up}>+{(rising[0].change * 100).toFixed(1)} pp</b> of new postings, {Math.round(rising[0].p0 * 100)}% → {Math.round(rising[0].p1 * 100)}% · {compared}</>
          : `No skill's share changed clearly, ${compared}.`}
      next={status === 'ok' ? rising.slice(1, 3).map(row => ({ label: row.label, href: toggleHref(filter, 'skill', row.id), value: `+${(row.change * 100).toFixed(1)} pp` })) : []}
      more={{ label: 'All changes', href: '#trends', title: 'What is rising or falling, below' }} />
    <Insight icon="building" title="Who hires beginners"
      info={<><p>The direct employer with the most jobs open to beginners in this selection. Agency jobs are left out. Click it to filter the page.</p></>}
      main={employer?.label ?? 'No beginner jobs'}
      href={employer ? toggleHref(filter, 'company', employer.id) : undefined} selected={Boolean(employer && filter.company.includes(employer.id))}
      detail={employer ? <>{number(employer.count)} of {number(beginnerEmployers.base)} beginner jobs from direct employers</> : 'No direct employer in this selection says it is open to beginners.'}
      next={others.map(row => ({ label: row.label, href: toggleHref(filter, 'company', row.id), value: String(row.count) }))}
      more={{ label: 'All', href: employersMore, title: 'In the Builder: every direct employer with beginner jobs' }} />
  </section>;
}
