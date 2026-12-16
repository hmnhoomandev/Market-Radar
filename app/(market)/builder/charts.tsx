// The Builder's views: bars, grouped bars, 100% bars, heat map, profile (radar), map, trend lines and the table.
// Server components; the only interaction is links (every number opens its jobs) and CSS hover tips.

import Link from 'next/link';
import { cache } from 'react';
import s from './builder.module.css';
import { Bars } from '../../components/bars';
import { Icon } from '../../components/icons';
import { jobsLabel, monthLabel, number, percent, shortMonth } from '../../../lib/format';
import { url } from '../../../lib/query';
import { filterQuery, type Filter } from '../../../lib/metrics/filter';
import {
  dimensions, groupFilter, pickGroups, type BuilderState, type BuilderTable, type BuilderTrend, type DimensionKey, type Group,
} from '../../../lib/metrics/builder';
import { CantonMap } from '../canton-map';
import { JOBS_PATH } from '../../../lib/metrics/jobs';
import { MIN_BASE_SHARE } from '../../../lib/metrics/constants';

/** Series colours in a fixed order, validated for all pairs on the card surface (crimson, blue, yellow, aqua). */
export const SERIES = ['#a52442', '#257de0', '#e0a100', '#00a888'] as const;
/** Six colours for the segments of a 100% bar, validated for neighbouring pairs; past six, "Other" is grey. */
export const SEGMENTS = [...SERIES, '#7a52d1', '#eb6834'] as const;
const OTHER_COLOUR = '#b9c0cb';
type Count = BuilderState['count'];
type Order = BuilderState['sort'];
const linkProps = { prefetch: false } as const;

/** Rows a ranked list renders; "Show all" opens those past the first BAR_TOP, the CSV has every row. */
export const BAR_LIMIT = 50;
const BAR_TOP = 15;

/** Whether this visitor may open job lists (staff only); the page says so once per request. */
export const jobLists = cache(() => ({ open: false }));

export function jobsHref(filter: Filter, dimension: DimensionKey, key: string, other?: { dimension: DimensionKey; key: string }) {
  if (!jobLists().open) return null;
  const next = groupFilter(filter, dimension, key, other);
  return next ? url(JOBS_PATH, filterQuery(next)) : null;
}

function MaybeLink({ href, className, children, title }: { href: string | null; className: string; children: React.ReactNode; title?: string }) {
  return href ? <Link href={href} className={className} title={title} {...linkProps}>{children}</Link>
    : <span className={className} title={title} data-static="true">{children}</span>;
}

/** The jobs in a cell, and what the chosen count shows for it: jobs, share of its row or share of its column. */
function cellValue(table: BuilderTable, count: Count) {
  const counts = new Map(table.cells.map(item => [`${item.x}|${item.y}`, item.count]));
  const n = (row: Group, column: Group) => counts.get(`${row.key}|${column.key}`) ?? 0;
  const base = (row: Group, column: Group) => (count === 'share' ? row.jobs : count === 'column' ? column.jobs : 1);
  return {
    n,
    value: (row: Group, column: Group) => (count === 'jobs' ? n(row, column) : n(row, column) / Math.max(1, base(row, column))),
    label: (row: Group, column: Group) => (count === 'jobs' ? number(n(row, column)) : percent(n(row, column) / Math.max(1, base(row, column)), base(row, column))),
    base,
  };
}
const countWord = (count: Count) => (count === 'share' ? 'of the row' : count === 'column' ? 'of the column' : '');

/** One dimension: the shared ranked bars (share of all jobs in the selection and jobs), each row opening its jobs. */
export function RankedBars({ table, filter, top, sort }: { table: BuilderTable; filter: Filter; top: number; sort: Order }) {
  return <Bars caption={`${dimensions[table.x].label}: jobs per group`} base={table.total} top={BAR_TOP}
    rows={pickGroups(table.x, table.rows, Math.min(top, BAR_LIMIT), sort).map(row => ({
      key: row.key, label: row.label, count: row.jobs, share: row.jobs / Math.max(1, table.total), other: row.other,
      href: jobsHref(filter, table.x, row.key) ?? undefined,
    }))} />;
}

/** Two dimensions as grouped bars: per row, one bar for each of the four largest split values. */
export function GroupedBars({ table, filter, count, top, sort }: { table: BuilderTable; filter: Filter; count: Count; top: number; sort: Order }) {
  const columns = pickGroups(table.by!, table.columns, SERIES.length, 'jobs', false);
  const rows = pickGroups(table.x, table.rows, top, sort);
  const cell = cellValue(table, count);
  const max = Math.max(...rows.flatMap(row => columns.map(column => cell.value(row, column))), 1e-9);
  return <>
    <Legend items={columns.map(column => column.label)} />
    <ol className={s.groups}>
      {rows.map(row => <li key={row.key} data-radar-row={row.label}>
        <span className={s.groupLabel}>{row.label}<small>{jobsLabel(row.jobs)}</small></span>
        <span className={s.groupBars}>
          {columns.map((column, index) => {
            const n = cell.n(row, column);
            return <MaybeLink key={column.key} href={n ? jobsHref(filter, table.x, row.key, { dimension: table.by!, key: column.key }) : null} className={s.groupBar}
              title={`${row.label} · ${column.label}: ${jobsLabel(n)}${count !== 'jobs' ? ` (${cell.label(row, column)} ${countWord(count)})` : ''}`}>
              <span className={s.track}><i style={{ width: `${n ? Math.max(1, (cell.value(row, column) / max) * 100) : 0}%`, background: SERIES[index] }} /></span>
              <b>{cell.label(row, column)}</b>
            </MaybeLink>;
          })}
        </span>
      </li>)}
    </ol>
  </>;
}

/**
 * Two dimensions as 100% bars: each row's mix of the six largest split values, the rest as "Other". A job with
 * several split values counts in each, so a bar shows the mix of values among the row's jobs.
 */
export function StackedBars({ table, filter, top, sort }: { table: BuilderTable; filter: Filter; top: number; sort: Order }) {
  const columns = pickGroups(table.by!, table.columns, SEGMENTS.length, 'jobs', false);
  const shown = new Set(columns.map(column => column.key));
  const rows = pickGroups(table.x, table.rows, top, sort);
  const cell = cellValue(table, 'jobs');
  const rest = (row: Group) => table.cells.filter(item => item.x === row.key && !shown.has(item.y)).reduce((sum, item) => sum + item.count, 0);
  return <>
    <ul className={s.legend} aria-label="Legend">
      {columns.map((column, index) => <li key={column.key}><i style={{ background: SEGMENTS[index] }} aria-hidden="true" />{column.label}</li>)}
      {rows.some(row => rest(row) > 0) && <li><i style={{ background: OTHER_COLOUR }} aria-hidden="true" />Other</li>}
    </ul>
    <ol className={s.stacks}>
      {rows.map(row => {
        const parts = [...columns.map((column, index) => ({ key: column.key, label: column.label, n: cell.n(row, column), colour: SEGMENTS[index], column })),
          { key: '', label: 'Other', n: rest(row), colour: OTHER_COLOUR, column: null }].filter(part => part.n > 0);
        const sum = parts.reduce((total, part) => total + part.n, 0);
        return <li key={row.key} data-radar-row={row.label}>
          <span className={s.groupLabel}>{row.label}<small>{jobsLabel(row.jobs)}</small></span>
          <span className={s.stack} aria-label={`${row.label}: ${parts.map(part => `${part.label} ${Math.round((part.n / sum) * 100)}%`).join(', ')}`}>
            {parts.map(part => {
              const width = (part.n / sum) * 100;
              const href = part.column ? jobsHref(filter, table.x, row.key, { dimension: table.by!, key: part.column.key }) : null;
              return <span key={part.key || 'other'} className={s.segmentSlot} style={{ width: `${width}%` }}>
                <MaybeLink href={href} className={s.segment} title={`${row.label} · ${part.label}: ${jobsLabel(part.n)}, ${Math.round(width)}%`}>
                  <i style={{ background: part.colour }} />
                  {width >= 9 && <b data-dark={String(part.colour === SEGMENTS[2])}>{Math.round(width)}%</b>}
                </MaybeLink>
              </span>;
            })}
          </span>
        </li>;
      })}
    </ol>
  </>;
}

/**
 * A profile (radar chart): for up to four groups of the first dimension, the share of their jobs in each of the
 * largest values of the split, one axis per value. Without a split, one shape: the share of all jobs per group.
 */
export function ProfileChart({ table, top, sort }: { table: BuilderTable; top: number; sort: Order }) {
  const split = Boolean(table.by);
  const axes = split ? pickGroups(table.by!, table.columns, Math.min(top, 12), sort, false) : pickGroups(table.x, table.rows, Math.min(top, 12), sort, false);
  if (axes.length < 3) return <p className="empty">A profile needs at least three {dimensions[split ? table.by! : table.x].plural} to draw.</p>;
  const series = split ? pickGroups(table.x, table.rows, SERIES.length, 'jobs', false) : [{ key: 'all', label: 'All jobs', other: false, sort: null, jobs: table.total }];
  const cell = cellValue(table, 'share');
  const value = (group: Group, axis: Group) => (split ? cell.value(group, axis) : axis.jobs / Math.max(1, table.total));
  const max = Math.max(...series.flatMap(group => axes.map(axis => value(group, axis))), 1e-9);
  const { top: scaleTop, steps } = ticks(max, true);
  const size = 560;
  const centre = size / 2;
  const radius = 170;
  const angle = (index: number) => -Math.PI / 2 + (index * 2 * Math.PI) / axes.length;
  const point = (index: number, v: number) => [centre + Math.cos(angle(index)) * radius * (v / scaleTop), centre + Math.sin(angle(index)) * radius * (v / scaleTop)] as const;
  const polygon = (values: number[]) => values.map((v, index) => point(index, v).map(n => n.toFixed(1)).join(',')).join(' ');
  return <figure className={s.profile}>
    {series.length > 1 && <Legend items={series.map(group => group.label)} line />}
    <p className={s.ringNote}>Outer ring: {Math.round(scaleTop * 100)}% of {split ? 'each group’s' : 'all'} jobs</p>
    <svg viewBox={`0 0 ${size} ${size - 40}`} role="img"
      aria-label={`Profile: share of jobs per ${dimensions[split ? table.by! : table.x].label.toLowerCase()}${split ? ` for the ${series.length} largest ${dimensions[table.x].plural}` : ''}; the table below has the numbers.`}>
      <g transform="translate(0,-20)">
        {steps.filter(step => step > 0).map(step => <polygon key={step} points={polygon(axes.map(() => step))} className={s.ring} />)}
        {axes.map((axis, index) => {
          const [x2, y2] = point(index, scaleTop);
          const [lx, ly] = point(index, scaleTop * 1.16);
          const anchor = Math.abs(lx - centre) < 8 ? 'middle' : lx > centre ? 'start' : 'end';
          return <g key={axis.key}>
            <line x1={centre} y1={centre} x2={x2} y2={y2} className={s.spoke} />
            <text x={lx} y={ly + 4} textAnchor={anchor} className={s.axisLabel}>{clip(axis.label, 24)}<title>{axis.label}</title></text>
          </g>;
        })}
        {/* Ring values along the first axis; the outer ring's value would touch the axis name, so its value is in the legend line. */}
        {steps.filter(step => step > 0 && step < scaleTop).map(step => <text key={step} x={centre + 5} y={centre - radius * (step / scaleTop) - 3} className={s.tick}>{Math.round(step * 100)}%</text>)}
        {series.map((group, index) => {
          const values = axes.map(axis => value(group, axis));
          return <g key={group.key}>
            <polygon points={polygon(values)} fill={SERIES[index]} fillOpacity={0.1} stroke={SERIES[index]} strokeWidth={2} strokeLinejoin="round" />
            {values.map((v, i) => {
              const [cx, cy] = point(i, v);
              return <circle key={axes[i].key} cx={cx} cy={cy} r={4} fill={SERIES[index]} stroke="#fff" strokeWidth={1.5} className={s.dot}>
                <title>{`${group.label} · ${axes[i].label}: ${Math.round(v * 100)}% of ${jobsLabel(group.jobs)}`}</title>
              </circle>;
            })}
          </g>;
        })}
      </g>
    </svg>
  </figure>;
}

/** Canton as the first dimension, on the map: darker for more jobs; each canton opens its jobs. */
export function BuilderMap({ table, filter }: { table: BuilderTable; filter: Filter }) {
  const cantons = table.rows.filter(row => row.key !== 'unknown').map(row => ({
    code: row.key, label: row.label, count: row.jobs, share: row.jobs / Math.max(1, table.total),
    href: jobsHref(filter, 'canton', row.key) ?? '', selected: false,
  }));
  return <div className={s.mapView}><CantonMap cantons={cantons} base={table.total} /></div>;
}

export function Legend({ items, line = false }: { items: string[]; line?: boolean }) {
  if (items.length < 2) return null;
  return <ul className={s.legend} aria-label="Legend">
    {items.map((item, index) => <li key={item} data-radar-row={item}><i data-line={String(line)} style={{ background: SERIES[index] }} aria-hidden="true" />{item}</li>)}
  </ul>;
}

const HEAT_STEPS = 5;

/** Two dimensions as a heat map in the canton map's colours: the largest rows and columns, darker for more; each cell opens its jobs. */
export function HeatMap({ table, filter, count, top, sort }: { table: BuilderTable; filter: Filter; count: Count; top: number; sort: Order }) {
  const columns = pickGroups(table.by!, table.columns, Math.min(top, 12), sort, false);
  const rows = pickGroups(table.x, table.rows, top, sort, false);
  const cell = cellValue(table, count);
  // A row (or column) too small for shares shows dashes, so its cells stay grey and do not set the scale.
  const tooSmall = (row: Group, column: Group) => count !== 'jobs' && cell.base(row, column) < MIN_BASE_SHARE;
  const max = Math.max(...rows.flatMap(row => columns.filter(column => !tooSmall(row, column)).map(column => cell.value(row, column))), 1e-9);
  const share = count !== 'jobs';
  const xLabel = dimensions[table.x].label.toLowerCase();
  const yLabel = dimensions[table.by!].label.toLowerCase();
  return <div className={s.heatScroll}>
    <table className={s.heat}>
      <caption className="sr-only">{dimensions[table.x].label} by {dimensions[table.by!].label.toLowerCase()}</caption>
      <thead><tr><th scope="col"><span className="sr-only">{dimensions[table.x].label}</span></th>
        {columns.map(column => <th key={column.key} scope="col" title={column.label} data-radar-row={column.label}>{column.label}</th>)}</tr></thead>
      <tbody>
        {rows.map(row => <tr key={row.key} data-radar-row={row.label}>
          <th scope="row" title={row.label}>{row.label}</th>
          {columns.map(column => {
            const n = cell.n(row, column);
            const v = cell.value(row, column);
            const step = n === 0 || tooSmall(row, column) ? 0 : Math.min(HEAT_STEPS, 1 + Math.floor((v / max) * (HEAT_STEPS - 0.001)));
            const rowShare = percent(n / Math.max(1, row.jobs), row.jobs);
            const columnShare = percent(n / Math.max(1, column.jobs), column.jobs);
            const href = n ? jobsHref(filter, table.x, row.key, { dimension: table.by!, key: column.key }) : null;
            return <td key={column.key}>
              <MaybeLink href={href} className={s.cell}>
                <span data-step={step}>{cell.label(row, column)}</span>
                <span className={s.tip} role="tooltip">
                  <b>{row.label} · {column.label}</b>
                  {jobsLabel(n)} · {rowShare} of this {xLabel}&apos;s jobs · {columnShare} of this {yLabel}&apos;s jobs
                  {href && <em>Click to open the jobs</em>}
                </span>
              </MaybeLink>
            </td>;
          })}
        </tr>)}
      </tbody>
    </table>
    <p className={s.scale} aria-hidden="true"><b>{count === 'share' ? 'Share of row' : count === 'column' ? 'Share of column' : 'Jobs'}</b><i data-step={0} />none
      <span className={s.ramp}>{Array.from({ length: HEAT_STEPS }, (_, step) => <i key={step} data-step={step + 1} />)}</span>
      {share ? `up to ${percent(max, 100)}` : `1 to ${number(max)}`}</p>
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

/** Rough text widths for the SVG tip box, at 12px Inter. */
const textWidth = (text: string, bold = false) => text.length * (bold ? 6.9 : 6.4);
const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/**
 * Jobs per created month as lines, one per series, with labels at the line ends. Hovering a month shows a guide
 * line and a tip with every series' value (CSS only); the table below has the same numbers.
 */
export function TrendChart({ trend, share }: { trend: BuilderTrend; share: boolean }) {
  const values = trend.series.map(series => series.counts.map((n, index) => (share ? (trend.totals[index] ? n / trend.totals[index] : null) : n)));
  const max = Math.max(0, ...values.flat().filter((v): v is number => v !== null));
  const { top, steps } = ticks(max, share);
  const plotW = W - M.left - M.right;
  const x = (index: number) => M.left + (trend.months.length === 1 ? plotW / 2 : (index / (trend.months.length - 1)) * plotW);
  const y = (v: number) => M.top + (1 - v / top) * (H - M.top - M.bottom);
  const format = (v: number) => (share ? `${Math.round(v * 100)}%` : number(v));
  const tickLabel = (month: string, index: number) => (index === 0 || month.endsWith('-01') ? `${shortMonth(month)} ${month.slice(2, 4)}` : shortMonth(month));
  const band = trend.months.length > 1 ? plotW / (trend.months.length - 1) : plotW;
  // End labels: at the last value, pushed apart so they do not overlap.
  const ends = trend.series.map((series, index) => ({ label: series.label, index, y: y(values[index].findLast(v => v !== null) ?? 0) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);

  const tipLines = (i: number) => trend.series.map((series, index) => ({
    label: clip(series.label, 28), color: SERIES[index],
    value: share ? `${values[index][i] === null ? '–' : format(values[index][i]!)} · ${number(series.counts[i])}` : number(series.counts[i]),
  }));
  return <figure className={s.trend}>
    {trend.series.length > 1 && <Legend items={trend.series.map(series => series.label)} line />}
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Jobs per month${trend.dimension ? ` for the ${trend.series.length} largest ${dimensions[trend.dimension].plural}` : ''}; the table below has the numbers.`}>
      {steps.map(step => <g key={step}>
        <line x1={M.left} x2={W - M.right} y1={y(step)} y2={y(step)} className={step === 0 ? s.axis : s.grid} />
        <text x={M.left - 8} y={y(step) + 4} textAnchor="end" className={s.tick}>{format(step)}</text>
      </g>)}
      {trend.months.map((month, index) => <text key={month} x={x(index)} y={H - M.bottom + 18} textAnchor="middle" className={s.tick}>{tickLabel(month, index)}</text>)}
      {trend.series.map((series, index) => {
        const points = values[index].map((v, i) => (v === null ? null : [x(i), y(v)] as const));
        const path = points.reduce((d, point, i) => (point ? `${d}${d && points[i - 1] ? 'L' : 'M'}${point[0].toFixed(1)},${point[1].toFixed(1)}` : d), '');
        return <g key={series.key}>
          <path d={path} fill="none" stroke={SERIES[index]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((point, i) => point && <circle key={i} cx={point[0]} cy={point[1]} r={3.5} fill={SERIES[index]} stroke="#fff" strokeWidth={1.5} />)}
        </g>;
      })}
      {ends.map(end => <g key={end.label}>
        <line x1={W - M.right + 8} x2={W - M.right + 18} y1={end.y} y2={end.y} stroke={SERIES[end.index]} strokeWidth={2} />
        <text x={W - M.right + 22} y={end.y + 4} className={s.endLabel}>{clip(end.label, 20)}</text>
      </g>)}
      {trend.months.map((month, i) => {
        const lines = tipLines(i);
        const title = monthLabel(month);
        const width = Math.max(textWidth(title, true) + 24, ...lines.map(line => 24 + 14 + textWidth(line.label) + 18 + textWidth(line.value, true)));
        const height = 30 + lines.length * 18;
        const left = x(i) + 14 + width > W ? x(i) - 14 - width : x(i) + 14;
        return <g key={month} className={s.col}>
          <rect x={x(i) - band / 2} y={M.top} width={band} height={H - M.top - M.bottom} fill="transparent" />
          <line x1={x(i)} x2={x(i)} y1={M.top} y2={H - M.bottom} className={s.guide} />
          {trend.series.map((series, index) => values[index][i] !== null &&
            <circle key={series.key} cx={x(i)} cy={y(values[index][i]!)} r={5} fill={SERIES[index]} stroke="#fff" strokeWidth={2} />)}
          <g className={s.colTip} transform={`translate(${left.toFixed(1)},${M.top + 2})`}>
            <rect width={width} height={height} rx={9} />
            <text x={12} y={20} className={s.colTipTitle}>{title}</text>
            {lines.map((line, index) => <g key={index} transform={`translate(12,${38 + index * 18})`}>
              <rect y={-8} width={9} height={9} rx={2} fill={line.color} stroke="none" />
              <text x={15}>{line.label}</text>
              <text x={width - 24} textAnchor="end" className={s.colTipValue}>{line.value}</text>
            </g>)}
          </g>
        </g>;
      })}
    </svg>
  </figure>;
}

/** Every group as a row, largest first (or A–Z): the accessible view of each chart and the CSV in small. Each row opens its jobs. */
export function GroupTable({ table, filter, limit, sort = 'jobs' }: { table: BuilderTable; filter: Filter; limit?: number; sort?: Order }) {
  const rows = new Map(table.rows.map(row => [row.key, row]));
  const columns = new Map(table.columns.map(column => [column.key, column]));
  const byName = (a: { x: Group; y: Group | null; count: number }, b: { x: Group; y: Group | null; count: number }) =>
    a.x.label.localeCompare(b.x.label) || (a.y?.label ?? '').localeCompare(b.y?.label ?? '') || b.count - a.count;
  const order = sort === 'name' ? byName : (a: { count: number }, b: { count: number }) => b.count - a.count;
  const entries = table.by
    ? [...table.cells].map(item => ({ x: rows.get(item.x)!, y: columns.get(item.y) ?? null, count: item.count })).sort(order)
    : table.rows.map(row => ({ x: row, y: null as Group | null, count: row.jobs })).sort(order);
  const shown = limit ? entries.slice(0, limit) : entries;
  return <div className="table-scroll">
    <table className={s.table}>
      <thead><tr><th scope="col">{dimensions[table.x].label}</th>{table.by && <th scope="col">{dimensions[table.by].label}</th>}
        <th scope="col" className={s.num}>Jobs</th><th scope="col" className={s.num}>{table.by ? 'Share of row' : 'Share of jobs'}</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
      <tbody>
        {shown.map(entry => {
          const base = table.by ? entry.x.jobs : table.total;
          const href = jobsHref(filter, table.x, entry.x.key, entry.y && table.by ? { dimension: table.by, key: entry.y.key } : undefined);
          const label = `${entry.x.label}${entry.y ? ` · ${entry.y.label}` : ''}`;
          return <tr key={`${entry.x.key}|${entry.y?.key ?? ''}`} data-link={String(Boolean(href))} data-radar-row={entry.x.label}>
            <td>{href ? <Link href={href} className={s.rowLink} aria-label={`${label}: open ${jobsLabel(entry.count)}`} {...linkProps}>{entry.x.label}</Link> : entry.x.label}</td>
            {table.by && <td>{entry.y?.label}</td>}
            <td className={s.num}>{number(entry.count)}</td><td className={s.num}>{percent(entry.count / Math.max(1, base), base)}</td>
            <td className={s.go}>{href && <Icon name="arrow" size={14} />}</td>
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
