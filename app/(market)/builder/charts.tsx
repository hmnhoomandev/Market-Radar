// The Builder's views: bars, grouped bars, heat map, trend lines and the table. Server components; the only
// interaction is links (every number opens its jobs) and CSS or native tooltips.

import Link from 'next/link';
import s from './builder.module.css';
import { number } from '../../../lib/format';
import { url } from '../../../lib/query';
import { filterQuery, type Filter } from '../../../lib/metrics/filter';
import { dimensions, groupFilter, type BuilderTable, type BuilderTrend, type DimensionKey, type Group } from '../../../lib/metrics/builder';
import { JOBS_PATH } from '../../../lib/metrics/jobs';
import { monthLabel, percent } from '../panels';

/** Series colours in a fixed order, validated for all pairs on the card surface (crimson, blue, yellow, aqua). */
export const SERIES = ['#a52442', '#257de0', '#e0a100', '#00a888'] as const;
const linkProps = { prefetch: false } as const;
const jobsWord = (count: number) => `${number(count)} ${count === 1 ? 'job' : 'jobs'}`;

export function jobsHref(filter: Filter, dimension: DimensionKey, key: string, other?: { dimension: DimensionKey; key: string }) {
  const next = groupFilter(filter, dimension, key, other);
  return next ? url(JOBS_PATH, filterQuery(next)) : null;
}

function MaybeLink({ href, className, children, title }: { href: string | null; className: string; children: React.ReactNode; title?: string }) {
  return href ? <Link href={href} className={className} title={title} {...linkProps}>{children}</Link>
    : <span className={className} title={title} data-static="true">{children}</span>;
}

/** One dimension: a ranked bar per group; the value is jobs or the share of all jobs in the selection. */
export function Bars({ table, filter, share, limit = 20 }: { table: BuilderTable; filter: Filter; share: boolean; limit?: number }) {
  const rows = table.rows.slice(0, limit);
  const value = (row: Group) => (share ? row.jobs / Math.max(1, table.total) : row.jobs);
  const max = Math.max(...rows.map(value), 1e-9);
  return <ol className={s.bars} aria-label={`${dimensions[table.x].label}: jobs per group`}>
    {rows.map(row => <li key={row.key}>
      <MaybeLink href={jobsHref(filter, table.x, row.key)} className={s.barRow} title={`${row.label}: ${jobsWord(row.jobs)}`}>
        <span className={s.barLabel}>{row.label}</span>
        <span className={s.track}><i style={{ width: `${(value(row) / max) * 100}%` }} data-other={String(row.other)} /></span>
        <b>{share ? percent(row.jobs / Math.max(1, table.total), table.total) : number(row.jobs)}</b>
      </MaybeLink>
    </li>)}
  </ol>;
}

/** Two dimensions as grouped bars: per row, one bar for each of the four largest split values. */
export function GroupedBars({ table, filter, share, limit = 10 }: { table: BuilderTable; filter: Filter; share: boolean; limit?: number }) {
  const columns = table.columns.filter(column => !column.other).slice(0, SERIES.length);
  const rows = table.rows.slice(0, limit);
  const count = (x: string, y: string) => table.cells.find(item => item.x === x && item.y === y)?.count ?? 0;
  const value = (row: Group, y: string) => (share ? count(row.key, y) / Math.max(1, row.jobs) : count(row.key, y));
  const max = Math.max(...rows.flatMap(row => columns.map(column => value(row, column.key))), 1e-9);
  return <>
    <Legend items={columns.map(column => column.label)} />
    <ol className={s.groups}>
      {rows.map(row => <li key={row.key}>
        <span className={s.groupLabel}>{row.label}<small>{jobsWord(row.jobs)}</small></span>
        <span className={s.groupBars}>
          {columns.map((column, index) => {
            const n = count(row.key, column.key);
            return <MaybeLink key={column.key} href={n ? jobsHref(filter, table.x, row.key, { dimension: table.by!, key: column.key }) : null} className={s.groupBar}
              title={`${row.label} · ${column.label}: ${jobsWord(n)}${share ? ` (${percent(n / Math.max(1, row.jobs), row.jobs)} of the row)` : ''}`}>
              <span className={s.track}><i style={{ width: `${(value(row, column.key) / max) * 100}%`, background: SERIES[index] }} /></span>
              <b>{share ? percent(n / Math.max(1, row.jobs), row.jobs) : number(n)}</b>
            </MaybeLink>;
          })}
        </span>
      </li>)}
    </ol>
  </>;
}

export function Legend({ items, line = false }: { items: string[]; line?: boolean }) {
  if (items.length < 2) return null;
  return <ul className={s.legend} aria-label="Legend">
    {items.map((item, index) => <li key={item}><i data-line={String(line)} style={{ background: SERIES[index] }} aria-hidden="true" />{item}</li>)}
  </ul>;
}

const HEAT_STEPS = 5;

/** Two dimensions as a heat map: the largest rows and columns, darker for more; each cell opens its jobs. */
export function HeatMap({ table, filter, share, rowLimit = 12, columnLimit = 8 }: {
  table: BuilderTable; filter: Filter; share: boolean; rowLimit?: number; columnLimit?: number;
}) {
  const columns = table.columns.filter(column => !column.other).slice(0, columnLimit);
  const rows = table.rows.filter(row => !row.other).slice(0, rowLimit);
  const count = (x: string, y: string) => table.cells.find(item => item.x === x && item.y === y)?.count ?? 0;
  const value = (row: Group, y: string) => (share ? count(row.key, y) / Math.max(1, row.jobs) : count(row.key, y));
  const max = Math.max(...rows.flatMap(row => columns.map(column => value(row, column.key))), 1e-9);
  const xLabel = dimensions[table.x].label.toLowerCase();
  return <div className={s.heatScroll}>
    <table className={s.heat}>
      <caption className="sr-only">{dimensions[table.x].label} by {dimensions[table.by!].label.toLowerCase()}</caption>
      <thead><tr><th scope="col"><span className="sr-only">{dimensions[table.x].label}</span></th>
        {columns.map(column => <th key={column.key} scope="col" title={column.label}>{column.label}</th>)}</tr></thead>
      <tbody>
        {rows.map(row => <tr key={row.key}>
          <th scope="row">{row.label}</th>
          {columns.map(column => {
            const n = count(row.key, column.key);
            const v = value(row, column.key);
            const step = n === 0 ? 0 : Math.min(HEAT_STEPS, 1 + Math.floor((v / max) * (HEAT_STEPS - 0.001)));
            const rowShare = percent(n / Math.max(1, row.jobs), row.jobs);
            const href = n ? jobsHref(filter, table.x, row.key, { dimension: table.by!, key: column.key }) : null;
            return <td key={column.key}>
              <MaybeLink href={href} className={s.cell}>
                <span data-step={step}>{share ? rowShare : number(n)}</span>
                <span className={s.tip} role="tooltip">
                  <b>{row.label} · {column.label}</b>
                  {jobsWord(n)} · {rowShare} of this {xLabel}&apos;s jobs
                  {href && <em>Open {jobsWord(n)} →</em>}
                </span>
              </MaybeLink>
            </td>;
          })}
        </tr>)}
      </tbody>
    </table>
    <p className={s.scale} aria-hidden="true">{share ? '0%' : '0'} {Array.from({ length: HEAT_STEPS + 1 }, (_, step) => <i key={step} data-step={step} />)}
      {share ? percent(max, 100) : number(max)}</p>
  </div>;
}

const W = 760;
const H = 280;
const M = { top: 14, right: 150, bottom: 36, left: 46 };

/** "Nice" axis maximum and ticks. */
function ticks(max: number, share: boolean) {
  if (max <= 0) return { top: share ? 0.1 : 4, steps: share ? [0, 0.05, 0.1] : [0, 1, 2, 3, 4] };
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(f => f * power).find(f => f >= raw) ?? power * 10;
  const cleanStep = share ? step : Math.max(1, Math.round(step));
  const top = Math.ceil(max / cleanStep) * cleanStep;
  return { top, steps: Array.from({ length: Math.round(top / cleanStep) + 1 }, (_, index) => index * cleanStep) };
}

/** Jobs per created month as lines, one per series; points carry native tooltips; labels sit at the line ends. */
export function TrendChart({ trend, share }: { trend: BuilderTrend; share: boolean }) {
  const values = trend.series.map(series => series.counts.map((n, index) => (share ? (trend.totals[index] ? n / trend.totals[index] : null) : n)));
  const max = Math.max(0, ...values.flat().filter((v): v is number => v !== null));
  const { top, steps } = ticks(max, share);
  const x = (index: number) => M.left + (trend.months.length === 1 ? 0 : (index / (trend.months.length - 1)) * (W - M.left - M.right));
  const y = (v: number) => M.top + (1 - v / top) * (H - M.top - M.bottom);
  const format = (v: number) => (share ? `${Math.round(v * 100)}%` : number(v));
  const monthShort = (month: string, index: number) => {
    const date = new Date(`${month}-01T00:00:00Z`);
    const name = new Intl.DateTimeFormat('en-CH', { month: 'short', timeZone: 'UTC' }).format(date);
    return index === 0 || month.endsWith('-01') ? `${name} ${month.slice(2, 4)}` : name;
  };
  // End labels: at the last value, pushed apart so they do not overlap.
  const ends = trend.series.map((series, index) => ({ label: series.label, index, y: y(values[index].findLast(v => v !== null) ?? 0) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
  return <figure className={s.trend}>
    {trend.series.length > 1 && <Legend items={trend.series.map(series => series.label)} line />}
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Jobs per month${trend.dimension ? ` for the ${trend.series.length} largest ${dimensions[trend.dimension].plural}` : ''}; the table below has the numbers.`}>
      {steps.map(step => <g key={step}>
        <line x1={M.left} x2={W - M.right} y1={y(step)} y2={y(step)} className={step === 0 ? s.axis : s.grid} />
        <text x={M.left - 8} y={y(step) + 4} textAnchor="end" className={s.tick}>{format(step)}</text>
      </g>)}
      {trend.months.map((month, index) => <text key={month} x={x(index)} y={H - M.bottom + 18} textAnchor="middle" className={s.tick}>{monthShort(month, index)}</text>)}
      {trend.series.map((series, index) => {
        const points = values[index].map((v, i) => (v === null ? null : [x(i), y(v)] as const));
        const path = points.reduce((d, point, i) => (point ? `${d}${d && points[i - 1] ? 'L' : 'M'}${point[0].toFixed(1)},${point[1].toFixed(1)}` : d), '');
        return <g key={series.key}>
          <path d={path} fill="none" stroke={SERIES[index]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((point, i) => point && <g key={i}>
            <circle cx={point[0]} cy={point[1]} r={4} fill={SERIES[index]} stroke="#fffcf7" strokeWidth={2} />
            <circle cx={point[0]} cy={point[1]} r={11} fill="transparent">
              <title>{`${series.label}, ${trend.months[i]}: ${jobsWord(series.counts[i])}${share ? ` (${format(values[index][i]!)} of the month's jobs)` : ''}`}</title>
            </circle>
          </g>)}
        </g>;
      })}
      {ends.map(end => <g key={end.label}>
        <line x1={W - M.right + 8} x2={W - M.right + 18} y1={end.y} y2={end.y} stroke={SERIES[end.index]} strokeWidth={2} />
        <text x={W - M.right + 22} y={end.y + 4} className={s.endLabel}>{end.label.length > 20 ? `${end.label.slice(0, 19)}…` : end.label}</text>
      </g>)}
    </svg>
  </figure>;
}

/** Every group as a row, largest first: the accessible view of each chart and the CSV in small. */
export function GroupTable({ table, filter, limit }: { table: BuilderTable; filter: Filter; limit?: number }) {
  const rows = new Map(table.rows.map(row => [row.key, row]));
  const columns = new Map(table.columns.map(column => [column.key, column]));
  const entries = table.by
    ? [...table.cells].sort((a, b) => b.count - a.count).map(item => ({ x: rows.get(item.x)!, y: columns.get(item.y) ?? null, count: item.count }))
    : table.rows.map(row => ({ x: row, y: null as Group | null, count: row.jobs })).sort((a, b) => b.count - a.count);
  const shown = limit ? entries.slice(0, limit) : entries;
  return <div className="table-scroll">
    <table className={s.table}>
      <thead><tr><th scope="col">{dimensions[table.x].label}</th>{table.by && <th scope="col">{dimensions[table.by].label}</th>}
        <th scope="col" className={s.num}>Jobs</th><th scope="col" className={s.num}>{table.by ? 'Share of row' : 'Share of jobs'}</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
      <tbody>
        {shown.map(entry => {
          const base = table.by ? entry.x.jobs : table.total;
          const href = jobsHref(filter, table.x, entry.x.key, entry.y && table.by ? { dimension: table.by, key: entry.y.key } : undefined);
          return <tr key={`${entry.x.key}|${entry.y?.key ?? ''}`}>
            <td>{entry.x.label}</td>{table.by && <td>{entry.y?.label}</td>}
            <td className={s.num}>{number(entry.count)}</td><td className={s.num}>{percent(entry.count / Math.max(1, base), base)}</td>
            <td>{href && <Link href={href} className="text-link" {...linkProps}>Open jobs →</Link>}</td>
          </tr>;
        })}
      </tbody>
    </table>
    {limit && entries.length > limit && <p className={s.more}>{number(limit)} of {number(entries.length)} groups. The CSV has all of them.</p>}
  </div>;
}

/** The trend's numbers as a table: months down, series across. */
export function TrendTable({ trend }: { trend: BuilderTrend }) {
  return <div className="table-scroll">
    <table className={s.table}>
      <thead><tr><th scope="col">Month</th>{trend.series.map(series => <th key={series.key} scope="col" className={s.num}>{series.label}</th>)}
        {trend.dimension && <th scope="col" className={s.num}>All jobs</th>}</tr></thead>
      <tbody>{trend.months.map((month, index) => <tr key={month}><td className={s.nowrap}>{monthLabel(month)}</td>
        {trend.series.map(series => <td key={series.key} className={s.num}>{number(series.counts[index])}</td>)}
        {trend.dimension && <td className={s.num}>{number(trend.totals[index])}</td>}</tr>)}</tbody>
    </table>
  </div>;
}
