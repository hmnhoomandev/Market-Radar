'use client';

// What an AI Radar answer shows (docs/insights-plan.md I15): its text and the figures it was built from, each with
// links to check it. Used by the chat on the AI Radar page.

import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { number, percent, shortMonth } from '../../lib/format';
import { parseRich, type Run } from '../../lib/radar/speech';
import type { Figure } from '../../lib/radar/types';
import { Icon } from '../components/icons';
import s from './radar.module.css';

/** The Builder's four validated series colours, for a trend with several lines. */
const LINES = ['#a52442', '#257de0', '#e0a100', '#00a888'];

/** The answer's text: paragraphs, lists and **bold** (lib/radar/speech.ts); `mark` highlights the word being spoken. */
export function RichText({ text, mark = null }: { text: string; mark?: [number, number] | null }) {
  const runs = (line: Run[]) => line.map((run, index) => {
    const body = marked(run, mark);
    return run.bold ? <b key={index}>{body}</b> : <Fragment key={index}>{body}</Fragment>;
  });
  return <div className={s.text}>{parseRich(text).map((block, index) => {
    if (block.kind === 'p') return <p key={index}>{block.lines.map((line, row) => <Fragment key={row}>{row > 0 && <br />}{runs(line)}</Fragment>)}</p>;
    const Tag = block.kind;
    return <Tag key={index}>{block.lines.map((line, row) => <li key={row}>{runs(line)}</li>)}</Tag>;
  })}</div>;
}

/** A run with the part inside `mark` (offsets in the answer) wrapped in <mark>. */
function marked(run: Run, mark: [number, number] | null): ReactNode {
  if (!mark || mark[1] <= run.at || mark[0] >= run.at + run.text.length) return run.text;
  const from = Math.max(0, mark[0] - run.at), to = Math.min(run.text.length, mark[1] - run.at);
  return <>{run.text.slice(0, from)}<mark className={s.spoken}>{run.text.slice(from, to)}</mark>{run.text.slice(to)}</>;
}

export function FigureCard({ figure, onFollow }: { figure: Figure; onFollow: () => void }) {
  return <figure className={s.figure}>
    <figcaption><b>{figure.title}</b><span>{figure.note}</span></figcaption>
    {figure.kind === 'bars' && <Bars figure={figure} onFollow={onFollow} />}
    {figure.kind === 'numbers' && <dl className={s.numbers}>
      {figure.numbers.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd><small>{item.detail}</small></div>)}
    </dl>}
    {figure.kind === 'trend' && <Trend figure={figure} />}
    {figure.kind === 'table' && <Table figure={figure} onFollow={onFollow} />}
    <div className={s.links}>
      {figure.links.map(link => <Link key={link.label} href={link.href} prefetch={false} onClick={onFollow}>{link.label}<Icon name="arrow" size={13} className="go" /></Link>)}
    </div>
  </figure>;
}

function Bars({ figure, onFollow }: { figure: Extract<Figure, { kind: 'bars' }>; onFollow: () => void }) {
  const max = Math.max(...figure.rows.map(row => Math.abs(row.value)), 1e-9);
  const value = (row: (typeof figure.rows)[number]) => figure.unit === 'points'
    ? `${row.value > 0 ? '+' : row.value < 0 ? '−' : ''}${Math.abs(row.value).toFixed(1)} pp`
    : figure.unit === 'share' ? percent(row.share, 10) : number(row.value);
  return <ol className={s.bars}>
    {figure.rows.map(row => {
      const body = <>
        <span className={s.barLabel} title={row.label}>{row.label}</span>
        <span className={s.track}><i style={{ width: `${Math.max(2, (Math.abs(row.value) / max) * 100)}%` }} data-negative={row.value < 0 || undefined} /></span>
        <span className={s.barValue} data-tone={figure.unit === 'points' ? (row.value < 0 ? 'down' : 'up') : undefined}>{value(row)}</span>
        {figure.unit === 'jobs' && <span className={s.barShare}>{percent(row.share, 10)}</span>}
      </>;
      return <li key={row.label}>{row.href
        ? <Link href={row.href} prefetch={false} onClick={onFollow} className={s.bar} title={`${row.label}: show the jobs`}>{body}</Link>
        : <div className={s.bar}>{body}</div>}</li>;
    })}
    {figure.more > 0 && <li className={s.more}>and {number(figure.more)} more</li>}
  </ol>;
}

function Trend({ figure }: { figure: Extract<Figure, { kind: 'trend' }> }) {
  const [width, height, left, bottom, top] = [340, 120, 30, 18, 8];
  const max = Math.max(1, ...figure.series.flatMap(series => series.counts));
  const x = (index: number) => left + (index * (width - left - 6)) / Math.max(1, figure.months.length - 1);
  const y = (count: number) => top + (1 - count / max) * (height - top - bottom);
  return <div className={s.trend}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${figure.title}: ${figure.series.map(series => `${series.label} ${series.counts.join(', ')}`).join('; ')}`}>
      <line x1={left} x2={width - 6} y1={y(0)} y2={y(0)} className={s.axis} />
      <line x1={left} x2={width - 6} y1={y(max)} y2={y(max)} className={s.grid} />
      <text x={left - 6} y={y(max) + 4} textAnchor="end">{number(max)}</text>
      <text x={left - 6} y={y(0) + 4} textAnchor="end">0</text>
      {figure.months.length > 0 && <>
        <text x={x(0)} y={height - 3} textAnchor="start">{shortMonth(figure.months[0])}</text>
        <text x={x(figure.months.length - 1)} y={height - 3} textAnchor="end">{shortMonth(figure.months.at(-1)!)}</text>
      </>}
      {figure.series.map((series, index) => <g key={series.label} style={{ color: LINES[index % LINES.length] }}>
        <polyline points={series.counts.map((count, month) => `${x(month)},${y(count)}`).join(' ')} className={s.line} />
        {series.counts.map((count, month) => <circle key={month} cx={x(month)} cy={y(count)} r={6} className={s.hit}>
          <title>{`${series.label} · ${shortMonth(figure.months[month])}: ${number(count)}`}</title></circle>)}
      </g>)}
    </svg>
    {figure.series.length > 1 && <ul className={s.legend}>
      {figure.series.map((series, index) => <li key={series.label}><i style={{ background: LINES[index % LINES.length] }} aria-hidden="true" />{series.label}</li>)}
    </ul>}
  </div>;
}

function Table({ figure, onFollow }: { figure: Extract<Figure, { kind: 'table' }>; onFollow: () => void }) {
  const max = Math.max(1e-9, ...figure.rows.flatMap(row => row.cells.map(cell => cell.share ?? 0)));
  return <div className={s.tableWrap}><table className={s.table}>
    <thead><tr><th scope="col"><span className="sr-only">Group</span></th>{figure.columns.map(column => <th key={column} scope="col" title={column}>{column}</th>)}</tr></thead>
    <tbody>{figure.rows.map(row => <tr key={row.label}>
      <th scope="row" title={row.label}>{row.label}</th>
      {row.cells.map((cell, index) => {
        const step = cell.share === null || !cell.jobs ? 0 : Math.min(5, 1 + Math.floor((cell.share / max) * 4.999));
        const label = cell.share === null ? number(cell.jobs) : percent(cell.share, 10);
        return <td key={index} data-step={step} title={`${number(cell.jobs)} jobs`}>
          {cell.href ? <Link href={cell.href} prefetch={false} onClick={onFollow}>{label}</Link> : label}</td>;
      })}
    </tr>)}</tbody>
  </table><p className={s.tableNote}>Share of each row&apos;s jobs</p></div>;
}
