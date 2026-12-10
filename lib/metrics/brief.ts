// The brief for coaches (docs/insights-plan.md I12): one page about a selection for one month (by default the
// last complete month), built from the same metrics as the Overview and the Builder, with a plain-text version
// to copy into a message.

import type { Connection } from '../data/db';
import { monthLabel, number, percent, periodLabel } from '../format';
import { builderTable, pickGroups } from './builder';
import { selectionLabel } from './explorer';
import type { Filter } from './filter';
import { addMonths, metricSource, trendsMetric, type Source, type TrendRow } from './index';
import { highlightsMetric, insightsMetric, percentChange, type HighlightsData, type LearnRow } from './insights';

export const BRIEF_PATH = '/brief';
const LIST_ROWS = 5;
const TECH_ROWS = 8;

/** The snapshot caveat (SNAPSHOT_CAVEAT) in the brief's words: it has counts of one month, not monthly bars. */
export const BRIEF_CAVEAT = 'The data is a snapshot of postings online on the as-of date. Older months hold only the postings still online, '
  + 'so the count of new postings rises against the month before in most snapshots; shares compare better than counts.';

export type BriefRow = { label: string; jobs: number; share: number | null };
export type BriefData = {
  source: Source;
  selection: string;
  /** The month (or the selected period) and the one before it. */
  period: { from: string; to: string; label: string; previous: string };
  /** The last complete months, newest first, for the month choice. */
  months: string[];
  figures: HighlightsData;
  roles: BriefRow[];
  technologies: BriefRow[];
  learn: { base: number; rows: LearnRow[] };
  employers: { base: number; rows: { id: string; label: string; count: number }[] };
  rising: { label: string; rows: TrendRow[] } | null;
};

/** The period of the brief: the selected one, or the last complete month before the as-of date. */
export function briefPeriod(filter: Filter, asOf: string | null) {
  const lastComplete = addMonths((asOf ?? new Date().toISOString()).slice(0, 7), -1);
  if (filter.from && filter.to) return { from: filter.from, to: filter.to, lastComplete };
  if (filter.from) return { from: filter.from, to: filter.from > lastComplete ? filter.from : lastComplete, lastComplete };
  if (filter.to) return { from: filter.to, to: filter.to, lastComplete };
  return { from: lastComplete, to: lastComplete, lastComplete };
}

export async function briefMetric(db: Connection, filter: Filter): Promise<BriefData> {
  const source = await metricSource(db);
  const { from, to, lastComplete } = briefPeriod(filter, source.asOf);
  const period: Filter = { ...filter, from, to };
  const figures = (await highlightsMetric(db, period)).data;
  const total = figures.jobs.total;
  const rows = (groups: { label: string; jobs: number }[]) => groups.map(group => ({ label: group.label, jobs: group.jobs, share: total > 0 ? group.jobs / total : null }));

  const roles = await builderTable(db, period, 'role', null);
  const languages = await builderTable(db, period, 'plang', null);
  const tools = await builderTable(db, period, 'tool', null);
  const technologies = [...languages.rows, ...tools.rows].sort((a, b) => b.jobs - a.jobs || a.label.localeCompare(b.label)).slice(0, TECH_ROWS);
  const insights = (await insightsMetric(db, period)).data;
  const trends = (await trendsMetric(db, filter)).data;
  const { p0, p1 } = trends.periods;

  return {
    source, selection: await selectionLabel(db, { ...filter, from: null, to: null }),
    period: { from, to, label: periodLabel(from, to), previous: periodLabel(figures.periods.before.from, figures.periods.before.to) },
    months: Array.from({ length: 12 }, (_, index) => addMonths(lastComplete, -index)),
    figures,
    roles: rows(pickGroups('role', roles.rows, LIST_ROWS, 'jobs', false)),
    technologies: rows(technologies),
    learn: { base: insights.learn.base, rows: insights.learn.status === 'ok' ? insights.learn.rows : [] },
    employers: { base: insights.beginnerEmployers.base, rows: insights.beginnerEmployers.rows.slice(0, LIST_ROWS) },
    rising: trends.status === 'ok' ? { label: `${periodLabel(p1.from, p1.to)} against ${periodLabel(p0.from, p0.to)}`, rows: trends.skills.rising } : null,
  };
}

/** "demo data" → "Demo data", for the start of a line. */
export const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`;

/** The brief as plain text, for "Copy as text"; the page adds its own address. */
export function briefText(data: BriefData) {
  const { figures } = data;
  const growth = percentChange(figures.jobs.created);
  const lines = [
    `Market Radar brief · ${data.period.label} · ${data.selection}`,
    `${capitalized(data.source.label)}, as of ${data.source.asOf ?? 'unknown'}`,
    '',
    `New IT postings: ${number(figures.jobs.total)}${growth === null ? '' : ` (${signed(Math.round(growth * 100))}% against ${data.period.previous})`}`,
    `Employers hiring directly: ${number(figures.employers.total)}`,
    `Open to beginners: ${percent(figures.entry.share, figures.entry.base)} (${number(figures.entry.count)} of ${number(figures.entry.base)})`,
    `For our learners: ${percent(figures.reach.share, figures.reach.base)} (${number(figures.reach.count)} of ${number(figures.reach.base)})`,
  ];
  const list = (title: string, items: string[]) => { if (items.length) lines.push('', title, ...items.map((item, index) => `${index + 1}. ${item}`)); };
  list('Roles with the most new postings', data.roles.map(row => `${row.label}: ${number(row.jobs)} (${percent(row.share, figures.jobs.total)})`));
  list('Technologies asked most', data.technologies.map(row => `${row.label}: ${number(row.jobs)} (${percent(row.share, figures.jobs.total)})`));
  list(`What beginner jobs ask for (${number(data.learn.base)} beginner jobs)`, data.learn.rows.map(row => `${row.label}: ${percent(row.share, data.learn.base)}`));
  list('Employers hiring beginners directly', data.employers.rows.map(row => `${row.label}: ${number(row.count)}`));
  if (data.rising) list(`Rising skills, share of new postings (${data.rising.label})`, data.rising.rows.map(row => `${row.label}: ${Math.round(row.p0 * 100)}% → ${Math.round(row.p1 * 100)}%`));
  lines.push('', BRIEF_CAVEAT);
  return lines.join('\n');
}

export const monthOption = (month: string) => ({ value: month, label: monthLabel(month) });
