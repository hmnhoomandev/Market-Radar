import Link from 'next/link';
import s from './overview.module.css';
import { Info } from '../components/info';
import { REACH_TITLE } from '../components/filters';
import { jobsLabel, number, percent, periodLabel, shortMonth } from '../../lib/format';
import { narrowNote } from '../../lib/metrics';
import { pointChange, type Span } from '../../lib/metrics/insights';
import type { Filter } from '../../lib/metrics/filter';
import { explorerHref, levelLabels, toggleHref } from '../../lib/metrics/explorer';
import type { Metrics } from './panels';

// The top of the Overview (docs/insights-plan.md I1, I2, I7): four key figures with their change against the
// period before. Every filter and every click on a chart changes them.

const linkProps = { scroll: false, prefetch: false } as const;
const shortSpan = (span: Span) => (span.from === span.to ? shortMonth(span.from) : `${shortMonth(span.from)}–${shortMonth(span.to)}`);

/** "▲ 2.1 pp vs Jun–Aug", in green or red. Only shares have a change: in a snapshot, counts rise by themselves. */
function Delta({ value, before }: { value: number | null; before: Span }) {
  if (value === null) return <span className={s.deltaNone}>too few to compare</span>;
  const shown = Math.round(value * 1000) / 10;
  const direction = shown > 0 ? 'up' : shown < 0 ? 'down' : 'flat';
  return <span className={s.delta} data-dir={direction} data-tone="share">
    <b>{direction === 'up' ? '▲' : direction === 'down' ? '▼' : '='} {Math.abs(shown)} pp</b> vs {shortSpan(before)}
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
  label: string; info: React.ReactNode; value: string; sub?: string; delta?: React.ReactNode; href?: string; on?: boolean; children?: React.ReactNode;
}) {
  return <div className={s.kpi} data-link={String(Boolean(href))} data-on={String(Boolean(on))} data-radar-row={label}>
    <div className={s.kpiLabel}>{href ? <Link href={href} {...linkProps} className={s.kpiLink}>{label}</Link> : label}<Info label={`About “${label}”`}>{info}</Info></div>
    <div className={s.kpiRow}><strong>{value}</strong>{children}</div>
    {sub && <small>{sub}</small>}
    {delta && <small>{delta}</small>}
  </div>;
}

export function KeyFigures({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { jobs, employers, entry, reach, periods } = metrics.highlights.data;
  const compared = `${periodLabel(periods.now.from, periods.now.to)} against ${periodLabel(periods.before.from, periods.before.to)}.`;
  const { narrow } = metrics.highlights.data;
  const caveat = <><p>{compared} Older months hold only postings still online.</p>{narrow > 0 && <p>{narrowNote(narrow)}</p>}</>;
  return <section className={s.kpis} aria-label="Key figures" data-radar="key-figures">
    <Kpi label="IT jobs" value={number(jobs.total)}
      info={<p>IT postings online now, repeats left out. The line shows new postings per month.</p>}>
      <Sparkline values={metrics.demand.data.months.filter(row => !row.partial).map(row => row.count)} />
    </Kpi>
    <Kpi label="Employers" value={number(employers.total)}
      info={<p>Employers hiring directly; agencies are not counted.</p>} />
    <Kpi label="Open to beginners" value={percent(entry.share, entry.base)} sub={`${number(entry.count)} of ${number(entry.base)} jobs`}
      delta={<Delta value={pointChange(entry.change)} before={periods.before} />}
      href={explorerHref(filter, next => { next.entry = !next.entry; })} on={filter.entry}
      info={<><p>Jobs that say they are open to beginners. Click to {filter.entry ? 'show all' : 'show only these'}.</p>{caveat}</>} />
    <Kpi label="For our learners" value={percent(reach.share, reach.base)} sub={`${number(reach.count)} of ${number(reach.base)} jobs`}
      delta={<Delta value={pointChange(reach.change)} before={periods.before} />}
      href={explorerHref(filter, next => { next.reach = !next.reach; })} on={filter.reach}
      info={<><p>{REACH_TITLE}. Click to {filter.reach ? 'show all' : 'show only these'}.</p>{caveat}</>} />
  </section>;
}

/** One 100% bar of the selection by level. A click on a part or its name filters; a second click removes it. */
export function LevelBar({ filter, metrics }: { filter: Filter; metrics: Metrics }) {
  const { base, rows } = metrics.highlights.data.levels;
  const { narrow } = metrics.highlights.data;
  if (!base) return null;
  const chosen = (level: string) => !filter.level.length || (filter.level as string[]).includes(level);
  const title = (row: typeof rows[number]) => `${levelLabels[row.level]}: ${jobsLabel(row.count)}`;
  return <section className={s.levels} aria-label="Jobs by level">
    <span className={s.kpiLabel}>Level<Info label="Level"><p>The level the posting states. Click to filter.</p>{narrow > 0 && <p>{narrowNote(narrow)}</p>}</Info></span>
    <div className={s.levelBar} aria-hidden="true">
      {rows.filter(row => row.count).map(row => <Link key={row.level} href={toggleHref(filter, 'level', row.level)} {...linkProps} tabIndex={-1}
        data-level={row.level} data-off={String(!chosen(row.level))} style={{ flexGrow: row.count }} title={title(row)} />)}
    </div>
    <div className={s.levelKey}>
      {rows.map(row => <Link key={row.level} href={toggleHref(filter, 'level', row.level)} {...linkProps} title={title(row)}
        data-level={row.level} data-on={String((filter.level as string[]).includes(row.level))}>
        <i aria-hidden="true" />{levelLabels[row.level]} <b>{percent(row.share, base)}</b></Link>)}
    </div>
  </section>;
}
