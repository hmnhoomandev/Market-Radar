// The jobs behind a figure, as grains (docs/radar-plan.md E10). Each scene reads the jobs with the same SQL as the
// metric of its figure, so the grains the stage counts are the jobs the tool counted. Titles go to the browser for
// the tips only, for the data the visitor may already see on the job pages (E13); they never go to the model.

import type { Connection } from '../data/db';
import { monthLabel, periodLabel } from '../format';
import { dimensionMembers, dimensions, isDimension, pickGroups, trendMonthList, type DimensionKey } from '../metrics/builder';
import { hardSkillRowsSql, jobsCte, monthSql, Params, reachableSql, readFilter, type Dimension, type Filter } from '../metrics/filter';
import { metricSource, trendPeriods, trendsMetric } from '../metrics/index';
import { insightsMetric, technologyLabel, technologySql } from '../metrics/insights';
import { one, type Query } from '../query';
import { GRAIN_LIMIT, isGrainScene, OTHER_PLACE, type GrainData, type GrainJob, type GrainPlace, type GrainScene } from './grains';

/** Each label once, as an index. */
class Labels {
  list: string[] = [];
  private index = new Map<string, number>();
  of(label: string) {
    let at = this.index.get(label);
    if (at === undefined) {
      at = this.list.length;
      this.list.push(label);
      this.index.set(label, at);
    }
    return at;
  }
}

/** The jobs of the filter (minus the ignored dimensions) by id, with extra columns over `j`. */
async function jobRows<T extends object>(db: Connection, filter: Filter, ignore: Dimension[], columns: (params: Params) => string = () => '') {
  const params = new Params();
  const head = `WITH ${jobsCte(filter, params, ignore)}`;
  const extra = columns(params);
  return (await db.query<{ id: string; title: string } & T>(`${head} SELECT j.id, radar_title(j.title) AS title${extra ? `, ${extra}` : ''} FROM j ORDER BY j.id`, params.values)).rows;
}

/** Rows over the jobs `j` of the filter (minus the ignored dimensions) from a body that selects `job_id` and more. */
async function labelRows<T extends { job_id: string }>(db: Connection, filter: Filter, ignore: Dimension[], body: string) {
  const params = new Params();
  return (await db.query<T>(`WITH ${jobsCte(filter, params, ignore)} ${body}`, params.values)).rows;
}

const byJob = (rows: { job_id: string; label: string }[]) => {
  const map = new Map<string, string[]>();
  for (const row of rows) map.set(row.job_id, [...(map.get(row.job_id) ?? []), row.label]);
  return map;
};

function finish(scene: GrainScene, places: GrainPlace[], sides: string[], labels: Labels, jobs: GrainJob[]): GrainData {
  return { scene, places, sides, labels: labels.list, jobs: jobs.slice(0, GRAIN_LIMIT), more: Math.max(0, jobs.length - GRAIN_LIMIT) };
}

/** Key figures: every job the shares count over, lit as the selection, open to beginners and for our learners. */
async function allJobs(db: Connection, filter: Filter) {
  // The shares leave out their own filter (the own-dimension rule of highlightsMetric), so the cloud holds those jobs too.
  const rows = await jobRows<{ entry: boolean; reach: boolean }>(db, filter, ['entry', 'reach'], () => `j.is_entry_level IS TRUE AS entry, ${reachableSql('j')} AS reach`);
  const labels = new Labels();
  const jobs = rows.map(row => {
    const lit: number[] = [];
    if ((!filter.entry || row.entry) && (!filter.reach || row.reach)) lit.push(labels.of('IT jobs'));
    if (row.entry && (!filter.reach || row.reach)) lit.push(labels.of('Open to beginners'));
    if (row.reach && (!filter.entry || row.entry)) lit.push(labels.of('For our learners'));
    return { id: row.id, title: row.title, at: 0, side: 0, lit };
  });
  return finish('all', [{ key: 'all', label: 'IT jobs' }], [], labels, jobs);
}

/** Gives every grain of a job its own id: the first keeps the job's, so it flies over from the scene before. */
function grainIds() {
  const seen = new Map<string, number>();
  return (job: string) => {
    const times = seen.get(job) ?? 0;
    seen.set(job, times + 1);
    return times ? { id: `${job}#${times + 1}`, job } : { id: job };
  };
}

/** Cantons on the map: each job at one canton, lit under every canton it counts in. */
async function mapJobs(db: Connection, filter: Filter) {
  const { groups, members } = await dimensionMembers(db, filter, 'canton');
  const places: GrainPlace[] = groups.map(group => ({ key: group.key, label: group.label }));
  const placeOf = new Map(groups.map((group, index) => [group.key, index]));
  const labelOf = new Map(groups.map(group => [group.key, group.label]));
  const keys = new Map<string, string[]>();
  for (const member of members) keys.set(member.job, [...(keys.get(member.job) ?? []), member.key]);
  const labels = new Labels();
  let others = false;
  const jobs = (await jobRows(db, filter, [])).map(row => {
    const own = keys.get(row.id) ?? [];
    // A job in several cantons stands at the first of them, in the order of the places.
    const at = Math.min(...own.map(key => placeOf.get(key) ?? Infinity));
    if (!Number.isFinite(at)) others = true;
    return { id: row.id, title: row.title, at: Number.isFinite(at) ? at : places.length, side: 0, lit: own.map(key => labels.of(labelOf.get(key) ?? key)) };
  });
  if (others) places.push({ key: OTHER_PLACE, label: 'Elsewhere' });
  return finish('map', places, [], labels, jobs);
}

/** Bars: a grain for each job of each of the rows, in the rows' order. */
function bars(rows: GrainPlace[], members: { id: string; title: string; keys: Set<string> }[], base: number, repeats: boolean) {
  const labels = new Labels();
  const idOf = grainIds();
  const jobs = rows.flatMap((place, at) => members.filter(job => job.keys.has(place.key))
    .map(job => ({ ...idOf(job.id), title: job.title, at, side: 0, lit: [labels.of(place.label)] })));
  return { ...finish('groups', rows, [], labels, jobs), base, repeats };
}

/** Count by one dimension: a bar for each row of the figure, picked as the tool picks them. */
async function groupedJobs(db: Connection, filter: Filter, x: DimensionKey, top: number) {
  const { groups, members } = await dimensionMembers(db, filter, x);
  const keys = new Map<string, Set<string>>();
  for (const member of members) keys.set(member.job, (keys.get(member.job) ?? new Set<string>()).add(member.key));
  const jobs = await jobRows(db, filter, []);
  const rows = pickGroups(x, groups, top, 'jobs').map(group => ({ key: group.key, label: group.label }));
  return bars(rows, jobs.map(job => ({ id: job.id, title: job.title, keys: keys.get(job.id) ?? new Set<string>() })), jobs.length, dimensions[x].multi);
}

/** Jobs per created month: one place per month of the trend, the jobs of other months left out. */
async function monthJobs(db: Connection, filter: Filter, x: DimensionKey | null) {
  const months = await trendMonthList(db, filter);
  const rows = await jobRows<{ month: string }>(db, filter, [], () => `${monthSql('j')} AS month`);
  const series = new Map<string, string[]>();
  if (x && x !== 'month') {
    const { groups, members } = await dimensionMembers(db, filter, x);
    const labelOf = new Map(groups.map(group => [group.key, group.label]));
    for (const member of members) series.set(member.job, [...(series.get(member.job) ?? []), labelOf.get(member.key) ?? member.key]);
  }
  const labels = new Labels();
  const jobs = rows.map(row => ({
    id: row.id, title: row.title, at: months.indexOf(row.month), side: 0,
    lit: [labels.of('All jobs'), ...(series.get(row.id) ?? []).map(label => labels.of(label))],
  }));
  return finish('months', months.map(month => ({ key: month, label: monthLabel(month) })), [], labels, jobs);
}

/** What to learn: a bar for each technology of the figure, of the beginner jobs that ask for it. */
async function skillJobs(db: Connection, filter: Filter) {
  const ignore: Dimension[] = ['entry', 'reach'];
  const beginner = `j.is_entry_level IS TRUE${filter.reach ? ` AND ${reachableSql('j')}` : ''}`;
  const rows = (await jobRows<{ beginner: boolean }>(db, filter, ignore, () => `(${beginner}) AS beginner`)).filter(row => row.beginner);
  const technologies = byJob((await labelRows<{ job_id: string; id: string; label: string }>(db, filter, ignore, `SELECT DISTINCT h.job_id, k.id,
    radar_label(k.label_en) AS label FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id WHERE ${technologySql('both')}`))
    .map(row => ({ job_id: row.job_id, label: technologyLabel(row.id, row.label) })));
  const shown = (await insightsMetric(db, filter)).data.learn.rows.map(row => ({ key: row.label, label: row.label }));
  return bars(shown, rows.map(row => ({ id: row.id, title: row.title, keys: new Set(technologies.get(row.id) ?? []) })), rows.length, true);
}

/** What rises and falls: for each skill of the figure, the postings of the earlier period and of the later one. */
async function compareJobs(db: Connection, filter: Filter) {
  const { p0, p1 } = trendPeriods((await metricSource(db)).asOf, filter.trendMonths);
  const ignore: Dimension[] = ['period'];
  const rows = await jobRows<{ period: number | null }>(db, filter, ignore, params => `CASE
    WHEN ${monthSql('j')} BETWEEN ${params.add(p0.from)} AND ${params.add(p0.to)} THEN 0
    WHEN ${monthSql('j')} BETWEEN ${params.add(p1.from)} AND ${params.add(p1.to)} THEN 1 END AS period`);
  const skills = byJob(await labelRows<{ job_id: string; label: string }>(db, filter, ignore, `SELECT DISTINCT h.job_id, radar_label(k.label_en) AS label
    FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id WHERE k.level = 'skill'`));
  const trends = (await trendsMetric(db, filter)).data;
  // The rows of the figure (lib/radar/tools.ts): every rising skill and the first three falling ones.
  const shown = trends.status === 'ok' ? [...trends.skills.rising, ...trends.skills.falling.slice(0, 3)].map(row => row.label) : [];
  const sides = [periodLabel(p0.from, p0.to), periodLabel(p1.from, p1.to)];
  const labels = new Labels();
  const idOf = grainIds();
  const jobs = shown.flatMap((skill, index) => [0, 1].flatMap(side => rows
    .filter(row => row.period === side && skills.get(row.id)?.includes(skill))
    .map(row => ({ ...idOf(row.id), title: row.title, at: index * 2 + side, side, lit: [labels.of(skill)] }))));
  const places = shown.flatMap(skill => sides.map((_, side) => ({ key: `${skill}:${side}`, label: skill })));
  return { ...finish('compare', places, sides, labels, jobs), totals: [0, 1].map(side => rows.filter(row => row.period === side).length) };
}

/**
 * The grains of a figure, from its URL (the figure's filter, `grains` = the scene, `x` = the dimension, `top` = how
 * many bars), or a message when the URL asks for something unknown.
 */
export async function grainData(db: Connection, query: Query): Promise<GrainData | string> {
  const scene = one(query, 'grains');
  if (!isGrainScene(scene)) return 'Unknown scene.';
  const rawX = one(query, 'x');
  const x = rawX && isDimension(rawX) ? rawX : null;
  const filter = await readFilter(db, query);
  switch (scene) {
    case 'all': return allJobs(db, filter);
    case 'map': return mapJobs(db, filter);
    case 'groups': return x ? groupedJobs(db, filter, x, Math.min(25, Math.max(3, Math.round(Number(one(query, 'top')) || 10)))) : 'Groups need a dimension.';
    case 'months': return monthJobs(db, filter, x);
    case 'skill': return skillJobs(db, filter);
    case 'compare': return compareJobs(db, filter);
  }
}
