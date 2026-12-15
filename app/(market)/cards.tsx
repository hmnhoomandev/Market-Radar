import Link from 'next/link';
import s from './overview.module.css';
import { Info } from '../components/info';
import { REACH_TITLE } from '../components/filters';
import { number, percent, periodLabel, shortMonth } from '../../lib/format';
import { narrowNote } from '../../lib/metrics';
import { percentChange, pointChange, type Span } from '../../lib/metrics/insights';
import type { Filter } from '../../lib/metrics/filter';
import { explorerHref } from '../../lib/metrics/explorer';
import type { Metrics } from './panels';

// The top of the Overview (docs/insights-plan.md I1, I2, I7): four key figures with their change against the
// period before. Every filter and every click on a chart changes them.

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
  label: string; info: React.ReactNode; value: string; sub?: string; delta: React.ReactNode; href?: string; on?: boolean; children?: React.ReactNode;
}) {
  return <div className={s.kpi} data-link={String(Boolean(href))} data-on={String(Boolean(on))} data-radar-row={label}>
    <div className={s.kpiLabel}>{href ? <Link href={href} {...linkProps} className={s.kpiLink}>{label}</Link> : label}<Info label={`About “${label}”`}>{info}</Info></div>
    <div className={s.kpiRow}><strong>{value}</strong>{children}</div>
    {sub && <small>{sub}</small>}
    <small>{delta}</small>
  </div>;
}

export function KeyFigures({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { jobs, employers, entry, reach, periods } = metrics.highlights.data;
  const compared = `${periodLabel(periods.now.from, periods.now.to)} against ${periodLabel(periods.before.from, periods.before.to)}.`;
  const { narrow } = metrics.highlights.data;
  const caveat = <><p>{compared} Older months hold only postings still online.</p>{narrow > 0 && <p>{narrowNote(narrow)}</p>}</>;
  return <section className={s.kpis} aria-label="Key figures" data-radar="key-figures">
    <Kpi label="IT jobs" value={number(jobs.total)}
      delta={<Delta value={percentChange(jobs.created)} unit="%" before={periods.before} />}
      info={<><p>IT postings online now, repeats left out. The change counts new postings: {number(jobs.created.before)} → {number(jobs.created.now)}.</p>{caveat}</>}>
      <Sparkline values={metrics.demand.data.months.filter(row => !row.partial).map(row => row.count)} />
    </Kpi>
    <Kpi label="Employers" value={number(employers.total)}
      delta={<Delta value={percentChange(employers.posting)} unit="%" before={periods.before} />}
      info={<><p>Employers hiring directly; agencies are not counted.</p>{caveat}</>} />
    <Kpi label="Open to beginners" value={percent(entry.share, entry.base)} sub={`${number(entry.count)} of ${number(entry.base)} jobs`}
      delta={<Delta value={pointChange(entry.change)} unit="pp" before={periods.before} />}
      href={explorerHref(filter, next => { next.entry = !next.entry; })} on={filter.entry}
      info={<><p>Jobs that say they are open to beginners. Click to {filter.entry ? 'show all' : 'show only these'}.</p>{caveat}</>} />
    <Kpi label="For our learners" value={percent(reach.share, reach.base)} sub={`${number(reach.count)} of ${number(reach.base)} jobs`}
      delta={<Delta value={pointChange(reach.change)} unit="pp" before={periods.before} />}
      href={explorerHref(filter, next => { next.reach = !next.reach; })} on={filter.reach}
      info={<><p>{REACH_TITLE}. Click to {filter.reach ? 'show all' : 'show only these'}.</p>{caveat}</>} />
  </section>;
}
