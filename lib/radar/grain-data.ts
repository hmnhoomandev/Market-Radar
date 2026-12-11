// The jobs behind a figure, as grains (docs/radar-plan.md E10). Each scene reads the jobs with the same SQL as the
// metric of its figure, so the grains the stage counts are the jobs the tool counted. Titles go to the browser for
// the tips only, for the data the visitor may already see on the job pages (E13); they never go to the model.

import type { Connection } from '../data/db';
import { monthLabel, periodLabel } from '../format';
import { dimensionMembers, dimensions, isDimension, pickGroups, trendMonthList, type DimensionKey } from '../metrics/builder';
import { hardSkillRowsSql, jobsCte, monthSql, Params, reachableSql, readFilter, type Dimension, type Filter } from '../metrics/filter';
import { metricSource, trendPeriods } from '../metrics/index';
import { technologyLabel, technologySql } from '../metrics/insights';
import { one, type Query } from '../query';
import { GRAIN_GROUPS, GRAIN_LIMIT, isGrainScene, OTHER_PLACE, type GrainData, type GrainJob, type GrainPlace, type GrainScene } from './grains';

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
  return (await db.query<{ id: string; title: string } & T>(`${head} SELECT j.id, j.title${extra ? `, ${extra}` : ''} FROM j ORDER BY j.id`, params.values)).rows;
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

/**
 * Count by one dimension: the largest groups each in a place (cantons on the map), the jobs lit under every group
 * they count in. Where a job has several values (skills, languages) a place could hold only some of a group's jobs,
 * so those jobs stay in one cloud and a group shows as its jobs lit there.
 */
async function groupedJobs(db: Connection, filter: Filter, x: DimensionKey, scene: 'map' | 'groups') {
  const { groups, members } = await dimensionMembers(db, filter, x);
  const cloud = scene === 'groups' && dimensions[x].multi;
  const shown = scene === 'map' ? groups : cloud ? [] : pickGroups(x, groups, GRAIN_GROUPS, 'jobs');
  const places: GrainPlace[] = shown.map(group => ({ key: group.key, label: group.label }));
  const placeOf = new Map(shown.map((group, index) => [group.key, index]));
  const labelOf = new Map(groups.map(group => [group.key, group.label]));
  const keys = new Map<string, string[]>();
  for (const member of members) keys.set(member.job, [...(keys.get(member.job) ?? []), member.key]);
  const labels = new Labels();
  let others = false;
  const jobs = (await jobRows(db, filter, [])).map(row => {
    const own = keys.get(row.id) ?? [];
    // A job with several values (cantons, skills) stands at the first of its places, in the order of the places.
    const at = cloud ? 0 : Math.min(...own.map(key => placeOf.get(key) ?? Infinity));
    if (!Number.isFinite(at)) others = true;
    return { id: row.id, title: row.title, at: Number.isFinite(at) ? at : places.length, side: 0, lit: own.map(key => labels.of(labelOf.get(key) ?? key)) };
  });
  if (cloud) return finish('all', [{ key: 'all', label: 'IT jobs' }], [], labels, jobs);
  if (others) places.push({ key: OTHER_PLACE, label: scene === 'map' ? 'Elsewhere' : 'Other jobs' });
  return finish(scene, places, [], labels, jobs);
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

/** What to learn: beginner jobs beside the other jobs of the selection, lit under each technology they ask for. */
async function skillJobs(db: Connection, filter: Filter) {
  const ignore: Dimension[] = ['entry', 'reach'];
  const beginner = `j.is_entry_level IS TRUE${filter.reach ? ` AND ${reachableSql('j')}` : ''}`;
  const rows = await jobRows<{ beginner: boolean }>(db, filter, ignore, () => `(${beginner}) AS beginner`);
  const technologies = byJob((await labelRows<{ job_id: string; id: string; label: string }>(db, filter, ignore, `SELECT DISTINCT h.job_id, k.id,
    k.label_en AS label FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id WHERE ${technologySql('both')}`))
    .map(row => ({ job_id: row.job_id, label: technologyLabel(row.id, row.label) })));
  const labels = new Labels();
  const sides = ['Beginner jobs', 'Other jobs'];
  const jobs = rows.map(row => {
    const side = row.beginner ? 0 : 1;
    return { id: row.id, title: row.title, at: side, side, lit: (technologies.get(row.id) ?? []).map(label => labels.of(label)) };
  });
  return finish('skill', sides.map((label, index) => ({ key: String(index), label })), sides, labels, jobs);
}

/** What rises and falls: the postings of the earlier period beside those of the later one, lit under each skill. */
async function compareJobs(db: Connection, filter: Filter) {
  const { p0, p1 } = trendPeriods((await metricSource(db)).asOf, filter.trendMonths);
  const ignore: Dimension[] = ['period'];
  const rows = await jobRows<{ period: number | null }>(db, filter, ignore, params => `CASE
    WHEN ${monthSql('j')} BETWEEN ${params.add(p0.from)} AND ${params.add(p0.to)} THEN 0
    WHEN ${monthSql('j')} BETWEEN ${params.add(p1.from)} AND ${params.add(p1.to)} THEN 1 END AS period`);
  const skills = byJob(await labelRows<{ job_id: string; label: string }>(db, filter, ignore, `SELECT DISTINCT h.job_id, k.label_en AS label
    FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id WHERE k.level = 'skill'`));
  const labels = new Labels();
  const sides = [periodLabel(p0.from, p0.to), periodLabel(p1.from, p1.to)];
  const jobs = rows.flatMap(row => (row.period === null ? [] : [{
    id: row.id, title: row.title, at: row.period, side: row.period, lit: (skills.get(row.id) ?? []).map(label => labels.of(label)),
  }]));
  return finish('compare', sides.map((label, index) => ({ key: String(index), label })), sides, labels, jobs);
}

/**
 * The grains of a figure, from its URL (the figure's filter, `grains` = the scene, `x` = the dimension), or a
 * message when the URL asks for something unknown.
 */
export async function grainData(db: Connection, query: Query): Promise<GrainData | string> {
  const scene = one(query, 'grains');
  if (!isGrainScene(scene)) return 'Unknown scene.';
  const rawX = one(query, 'x');
  const x = rawX && isDimension(rawX) ? rawX : null;
  const filter = await readFilter(db, query);
  switch (scene) {
    case 'all': return allJobs(db, filter);
    case 'map': return groupedJobs(db, filter, 'canton', 'map');
    case 'groups': return x ? groupedJobs(db, filter, x, 'groups') : 'Groups need a dimension.';
    case 'months': return monthJobs(db, filter, x);
    case 'skill': return skillJobs(db, filter);
    case 'compare': return compareJobs(db, filter);
  }
}
