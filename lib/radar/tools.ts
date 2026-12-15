// AI Radar's tools (docs/insights-plan.md I14, I15). Each calls the metric functions the pages use and returns
// a compact result for the model and a figure for the panel, with links that open the same numbers in the
// Builder, on the Overview or as a job list. Only labels and counts leave the server: posting texts and job
// titles never do.

import type { ToolDefinition } from '../ai/openrouter';
import type { Connection } from '../data/db';
import { dayLabel, number, percent, periodLabel } from '../format';
import { MIN_BASE_SHARE } from '../metrics/constants';
import { BUILDER_PATH, builderQuery, builderTable, builderTrend, dimensionKeys, dimensions, groupFilter, isDimension, pickGroups, type BuilderState, type DimensionKey } from '../metrics/builder';
import { filterHref, OVERVIEW_PATH, selectionLabel } from '../metrics/explorer';
import { educationBuckets, experienceBuckets, hardSkillRowsSql, levelBuckets, readFilter, type Filter } from '../metrics/filter';
import { narrowNote, SNAPSHOT_CAVEAT, trendsMetric, type Source, type TrendRow } from '../metrics/index';
import { highlightsMetric, insightsMetric, percentChange, pointChange, PROGRAMMING, SQL, technologyLabel } from '../metrics/insights';
import { JOBS_PATH } from '../metrics/jobs';
import type { Query } from '../query';
import { GRAINS_PATH, type GrainScene } from './grains';
import type { FigureDraft } from './types';

export type ToolContext = { db: Connection; source: Source };
export type ToolOutcome = { result: Record<string, unknown>; figures: FigureDraft[] };

// The filter in the tools' words ------------------------------------------------------------------------------

/** Tool filter keys and the URL parameters (and Filter lists) they stand for. */
const listParameters = {
  canton: 'canton', role: 'role', occupation: 'occ', skill: 'skill', soft_skill: 'soft',
  language: 'lang', employer: 'company', experience: 'exp', education: 'edu', level: 'level', source: 'source',
} as const;

const ids = (description: string) => ({ type: 'array', items: { type: 'string' }, description });
const filterSchema = {
  type: 'object',
  description: 'Which jobs to count. Leave out everything the question does not restrict. Ids come from find_values.',
  properties: {
    canton: ids('Canton codes, such as ZH, BE, VD, GE.'),
    role: ids('Role family ids.'),
    occupation: ids('Occupation ids.'),
    skill: ids('Hard skill ids: skill areas, skills, tools and programming languages.'),
    skill_match: { type: 'string', enum: ['any', 'all'], description: 'With several skills: jobs with any of them (the default) or with all of them.' },
    soft_skill: ids('Soft skill ids.'),
    language: ids('Spoken language codes, such as de, fr, it, en: jobs that ask for this language.'),
    employer: ids('Employer ids.'),
    experience: { type: 'array', items: { type: 'string', enum: [...experienceBuckets] }, description: 'Years of experience asked.' },
    education: { type: 'array', items: { type: 'string', enum: [...educationBuckets] }, description: 'Education asked: none, vocational (EBA, EFZ), tertiary (HF, FH, university).' },
    level: { type: 'array', items: { type: 'string', enum: [...levelBuckets] }, description: 'Level of the position; unknown = not stated.' },
    source: ids('Where the postings came from: x28, techmap, headcountlabs.'),
    beginners: { type: 'boolean', description: 'Only jobs open to beginners.' },
    our_learners: { type: 'boolean', description: 'Only jobs for our learners: open to beginners and no German above B1.' },
    direct_employers_only: { type: 'boolean', description: 'Leave out jobs posted through recruitment agencies.' },
    from: { type: 'string', description: 'First created month, YYYY-MM.' },
    to: { type: 'string', description: 'Last created month, YYYY-MM.' },
  },
  additionalProperties: false,
};

const strings = (value: unknown) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])
  .filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean);

/** The URL parameters of a tool filter, so that readFilter checks every id as it does for a page. */
export function toolQuery(input: unknown): Query {
  const filter = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const query: Query = {};
  for (const [key, parameter] of Object.entries(listParameters)) {
    const values = strings(filter[key]);
    if (values.length) query[parameter] = values;
  }
  if (filter.skill_match === 'all') query.skill_match = 'all';
  if (filter.beginners === true) query.entry = '1';
  if (filter.our_learners === true) query.reach = '1';
  if (filter.direct_employers_only === true) query.agencies = 'exclude';
  for (const end of ['from', 'to'] as const) if (typeof filter[end] === 'string') query[end] = filter[end];
  return query;
}

/** A page's filter in the tools' words, so the model can reuse it. */
export function toolFilter(filter: Filter): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, parameter] of Object.entries(listParameters)) if (filter[parameter].length) out[key] = [...filter[parameter]];
  if (filter.skillMatch === 'all' && filter.skill.length > 1) out.skill_match = 'all';
  if (filter.entry) out.beginners = true;
  if (filter.reach) out.our_learners = true;
  if (filter.excludeAgencies) out.direct_employers_only = true;
  if (filter.from) out.from = filter.from;
  if (filter.to) out.to = filter.to;
  return out;
}

/** The selection in words (shared with saved reports). */
export const describeSelection = selectionLabel;

// Helpers ----------------------------------------------------------------------------------------------------

/**
 * A percentage or a change in points as it is said (docs/radar-refine-plan.md F5): a whole number, because decimals are
 * hard to follow by ear; only below 1 it keeps one decimal, so that 0.6 does not become 1 or nothing.
 */
export const spokenNumber = (value: number) => (Math.abs(value) >= 1 ? Math.round(value) : Math.round(value * 10) / 10);
/** A share in percent, or null when the base is too small to give one (metrics §1.5). */
const pct = (count: number, base: number) => (base >= MIN_BASE_SHARE ? spokenNumber((count / base) * 100) : null);
const share = (count: number, base: number) => (base > 0 ? count / base : null);
const points = (change: number | null) => (change === null ? null : spokenNumber(change * 100));

async function readToolFilter(db: Connection, input: unknown) {
  const filter = await readFilter(db, toolQuery(input));
  const unknown = filter.dropped.length
    ? { unknown_values: filter.dropped, hint: 'These values were not found and were ignored. Use find_values for ids.' } : {};
  return { filter, unknown };
}

const note = (context: ToolContext, selection: string, base: number) =>
  `${selection} · ${context.source.label} · ${dayLabel(context.source.asOf)} · ${number(base)} ${base === 1 ? 'job' : 'jobs'}`;
const builderHref = (filter: Filter, state: Partial<BuilderState> & Pick<BuilderState, 'x'>) =>
  filterHref(BUILDER_PATH, filter, undefined, builderQuery({ by: null, view: 'bars', count: 'jobs', top: null, sort: 'jobs', ...state }));
const jobsLink = (filter: Filter) => ({ label: 'Show jobs', href: filterHref(JOBS_PATH, filter) });
/** Where Grains reads the jobs of a figure (lib/radar/grain-data.ts). */
const grainsHref = (filter: Filter, scene: GrainScene, x?: DimensionKey | null, top?: number) =>
  filterHref(GRAINS_PATH, filter, undefined, { grains: scene, x: x ?? undefined, top: top ? String(top) : undefined });

// find_values ------------------------------------------------------------------------------------------------

const kinds = ['canton', 'role', 'occupation', 'skill', 'soft_skill', 'language', 'employer'] as const;
type Kind = typeof kinds[number];

/** Each kind with its values that occur in IT jobs, their job counts, and extra words to match (other names). */
const candidatesSql: Record<Kind, string> = {
  canton: `SELECT c.code AS id, c.label, NULL::text AS level, NULL::text AS parent, c.labels::text AS words,
    (SELECT count(DISTINCT l.job_id) FROM radar_job_locations l JOIN radar_universe u ON u.id = l.job_id WHERE l.canton = c.code)::int AS jobs
    FROM radar_cantons c`,
  role: `SELECT f.id, f.label_en AS label, NULL::text AS level, NULL::text AS parent, '' AS words,
    (SELECT count(*) FROM radar_universe u WHERE u.role_family_id = f.id)::int AS jobs FROM radar_role_family_catalog f WHERE f.is_it`,
  occupation: `SELECT o.id, o.label_en AS label, NULL::text AS level, NULL::text AS parent, '' AS words, count(*)::int AS jobs
    FROM radar_universe u JOIN radar_occupations o ON o.id = u.occupation_id GROUP BY o.id, o.label_en`,
  skill: `SELECT k.id, k.label_en AS label, k.level, k.parent_id AS parent,
    coalesce(k.alt_labels::text, '') || ' ' || coalesce((SELECT string_agg(a.alias, ' ') FROM radar_aliases a
      WHERE a.concept_type = 'skill' AND a.concept_id = k.id), '') AS words, c.jobs
    FROM (SELECT h.skill_id, count(DISTINCT h.job_id)::int AS jobs FROM (${hardSkillRowsSql}) h JOIN radar_universe u ON u.id = h.job_id GROUP BY h.skill_id) c
    JOIN radar_skills k ON k.id = c.skill_id`,
  soft_skill: `SELECT k.id, k.label_en AS label, NULL::text AS level, NULL::text AS parent, '' AS words, count(DISTINCT s.job_id)::int AS jobs
    FROM radar_job_skills s JOIN radar_universe u ON u.id = s.job_id JOIN radar_skills k ON k.id = s.skill_id
    WHERE k.kind = 'soft' AND s.origin <> 'inferred' GROUP BY k.id, k.label_en`,
  language: `SELECT g.code AS id, g.label_en AS label, NULL::text AS level, NULL::text AS parent, g.code AS words,
    (SELECT count(DISTINCT r.job_id) FROM radar_job_languages_resolved r JOIN radar_universe u ON u.id = r.job_id
      WHERE r.language = g.code AND r.requirement <> 'preferred')::int AS jobs FROM radar_languages g`,
  employer: `SELECT c.id, c.name AS label, NULL::text AS level, NULL::text AS parent, '' AS words, count(*)::int AS jobs
    FROM radar_universe u JOIN radar_companies c ON c.id = u.company_id GROUP BY c.id, c.name`,
};

/** Lower case, no accents, only letters, digits and the signs in C++, C# and .NET. */
export const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ').trim();

type Candidate = { id: string; label: string; level: string | null; parent: string | null; words: string; jobs: number };
const skillType = (row: Candidate) => (row.level === 'category' ? 'skill area'
  : row.parent === PROGRAMMING || row.id === SQL ? 'programming language' : row.level === 'tool' ? 'tool' : 'skill');

export async function findValues(db: Connection, kind: Kind, text: string) {
  const rows = (await db.query<Candidate>(candidatesSql[kind])).rows.filter(row => row.jobs > 0);
  const query = fold(text);
  const scored = rows.flatMap(row => {
    const label = fold(row.label);
    if (!query) return [{ row, score: 0 }];
    const words = ` ${label} ${fold(row.words)} ${fold(row.id)} `;
    const score = label === query ? 0 : ` ${label}`.includes(` ${query}`) ? 1 : words.includes(` ${query}`) ? 2 : words.includes(query) ? 3 : -1;
    return score < 0 ? [] : [{ row, score }];
  }).sort((a, b) => a.score - b.score || b.row.jobs - a.row.jobs || a.row.label.localeCompare(b.row.label));
  const limit = query ? 10 : 15;
  return {
    kind, text,
    matches: scored.slice(0, limit).map(({ row }) => ({
      id: row.id, label: kind === 'skill' ? technologyLabel(row.id, row.label) : row.label, it_jobs: row.jobs,
      ...(kind === 'skill' ? { type: skillType(row) } : {}),
    })),
    more: Math.max(0, scored.length - limit),
  };
}

// The tools ---------------------------------------------------------------------------------------------------

const dimensionList = dimensionKeys.map(key => `${key} (${dimensions[key].label})`).join(', ');

export const radarTools: ToolDefinition[] = [
  {
    name: 'find_values',
    description: 'Looks up the ids of cantons, role families, occupations, hard skills (skill areas, skills, tools and programming languages), soft skills, spoken languages or employers by name, with their number of IT jobs. Call it before filtering by any name, and use the ids it returns. Use a short keyword in English or a Swiss language ("python", "data", "zurich", "genf"). An empty text lists the largest.',
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: [...kinds] }, text: { type: 'string' } },
      required: ['kind', 'text'], additionalProperties: false,
    },
  },
  {
    name: 'key_figures',
    description: 'The headline numbers of a selection: how many IT jobs, how many companies post their own jobs (a count of companies, not of jobs), and how many jobs are open to beginners and for our learners, each with the change between the last two periods. Use it for "how many" and "what share" questions about one selection.',
    parameters: { type: 'object', properties: { filter: filterSchema }, additionalProperties: false },
  },
  {
    name: 'count_by',
    description: `Ranks the groups of one dimension within a selection, largest first, with each group's number of jobs and share of the selection. Use it for "which", "where", "top" and "compare" questions; to compare two groups, filter on both or use split_by (a cross table with the share of each row). Dimensions: ${dimensionList}.`,
    parameters: {
      type: 'object',
      properties: {
        dimension: { type: 'string', enum: dimensionKeys },
        split_by: { type: 'string', enum: dimensionKeys },
        top: { type: 'integer', minimum: 3, maximum: 25, description: 'How many groups to return; 10 by default.' },
        filter: filterSchema,
      },
      required: ['dimension'], additionalProperties: false,
    },
  },
  {
    name: 'trend',
    description: 'How many of the postings online on the as-of date were created in each month (the last 12 complete months, or the selected period), for the selection or for the 4 largest groups of a dimension. Older postings are taken down over time, so this shows how old the current postings are, not demand: never present it as growth. For what is growing, use rising_and_falling.',
    parameters: {
      type: 'object',
      properties: { dimension: { type: 'string', enum: dimensionKeys.filter(key => key !== 'month') }, filter: filterSchema },
      additionalProperties: false,
    },
  },
  {
    name: 'what_to_learn',
    description: 'For "what should I learn" questions: the technologies (programming languages and tools) that the beginner jobs of a selection ask for most, with how much more often than in all jobs, and the employers that post the most beginner jobs directly.',
    parameters: { type: 'object', properties: { filter: filterSchema }, additionalProperties: false },
  },
  {
    name: 'rising_and_falling',
    description: 'For "what is growing" questions: the skills and role families whose share of new postings rose or fell significantly between the last two periods of 3 (or 6) complete months, with the number of postings in each period. Shares are fairer than counts here, because older postings are taken down over time.',
    parameters: {
      type: 'object',
      properties: { months: { type: 'integer', enum: [3, 6] }, filter: filterSchema },
      additionalProperties: false,
    },
  },
];

/** What the panel shows while a tool runs. */
export function toolStatus(name: string, args: Record<string, unknown>) {
  const label = (value: unknown) => (typeof value === 'string' && isDimension(value) ? dimensions[value].label.toLowerCase() : 'group');
  switch (name) {
    case 'find_values': return `Looking up “${String(args.text ?? '').slice(0, 40)}”…`;
    case 'key_figures': return 'Reading the key figures…';
    case 'count_by': return `Counting jobs by ${label(args.dimension)}${args.split_by ? ` and ${label(args.split_by)}` : ''}…`;
    case 'trend': return 'Following the jobs month by month…';
    case 'what_to_learn': return 'Checking what beginner jobs ask for…';
    case 'rising_and_falling': return 'Comparing the last months with the months before…';
    default: return 'Looking at the data…';
  }
}

async function keyFigures(context: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const { filter, unknown } = await readToolFilter(context.db, args.filter);
  const selection = await describeSelection(context.db, filter);
  const data = (await highlightsMetric(context.db, filter)).data;
  const { now, before } = data.periods;
  const growth = percentChange(data.jobs.created);
  const shareOf = (part: typeof data.entry) => ({ jobs: part.count, of_jobs: part.base, percent: pct(part.count, part.base) });
  const figure: FigureDraft = {
    kind: 'numbers', title: 'Key figures', note: note(context, selection, data.jobs.total),
    numbers: [
      { label: 'IT jobs', value: number(data.jobs.total), detail: growth === null ? 'too few to compare' : `${growth >= 0 ? '+' : ''}${Math.round(growth * 100)}% new vs ${periodLabel(before.from, before.to)}` },
      { label: 'Employers', value: number(data.employers.total), detail: 'hiring directly' },
      { label: 'Open to beginners', value: percent(data.entry.share, data.entry.base), detail: `${number(data.entry.count)} of ${number(data.entry.base)} jobs` },
      { label: 'For our learners', value: percent(data.reach.share, data.reach.base), detail: `${number(data.reach.count)} of ${number(data.reach.base)} jobs` },
    ],
    links: [{ label: 'Open the Overview', href: filterHref(OVERVIEW_PATH, filter) }, jobsLink(filter)],
    view: { href: filterHref(OVERVIEW_PATH, filter), target: 'key-figures' },
    grains: grainsHref(filter, 'all'),
  };
  return {
    result: {
      selection, it_jobs: data.jobs.total, companies_posting_directly: data.employers.total,
      open_to_beginners: shareOf(data.entry), for_our_learners: shareOf(data.reach),
      change: {
        compared: `${periodLabel(now.from, now.to)} against ${periodLabel(before.from, before.to)}`,
        new_postings: { now: data.jobs.created.now, before: data.jobs.created.before, change_percent: points(growth) },
        companies_posting: { now: data.employers.posting.now, before: data.employers.posting.before, change_percent: points(percentChange(data.employers.posting)) },
        open_to_beginners_share_change_points: points(pointChange(data.entry.change)),
        for_our_learners_share_change_points: points(pointChange(data.reach.change)),
      },
      caveat: data.narrow ? `${SNAPSHOT_CAVEAT} ${narrowNote(data.narrow)}` : SNAPSHOT_CAVEAT, ...unknown,
    },
    figures: [figure],
  };
}

const dimensionArg = (value: unknown): DimensionKey | null => (typeof value === 'string' && isDimension(value) ? value : null);

async function countBy(context: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const x = dimensionArg(args.dimension);
  if (!x) return { result: { error: `Unknown dimension. Use one of: ${dimensionKeys.join(', ')}.` }, figures: [] };
  const splitBy = dimensionArg(args.split_by);
  const by = splitBy && splitBy !== x ? splitBy : null;
  const top = Math.min(25, Math.max(3, Math.round(Number(args.top) || 10)));
  const { filter, unknown } = await readToolFilter(context.db, args.filter);
  const selection = await describeSelection(context.db, filter);
  const table = await builderTable(context.db, filter, x, by);
  const rows = pickGroups(x, table.rows, top, 'jobs');
  const several = dimensions[x].multi ? { note: 'A job can count in several groups (several cantons, skills or languages), so the shares can add up to more than 100%.' } : {};
  const title = `IT jobs by ${dimensions[x].label.toLowerCase()}${by ? ` and ${dimensions[by].label.toLowerCase()}` : ''}`;
  const jobsOf = (key: string, other?: { dimension: DimensionKey; key: string }) => {
    const group = groupFilter(filter, x, key, other);
    return group ? filterHref(JOBS_PATH, group) : null;
  };
  const links = [{ label: 'Open in Builder', href: builderHref(filter, { x, by, view: by ? 'heat' : 'bars', count: by ? 'share' : 'jobs' }) }, jobsLink(filter)];
  // The Tour shows cantons on the Builder's map, everything else as in the link.
  const view = { href: x === 'canton' && !by ? builderHref(filter, { x, view: 'map' }) : links[0].href, target: 'result' };
  const grains = x === 'canton' && !by ? grainsHref(filter, 'map', x) : grainsHref(filter, 'groups', x, by ? Math.min(top, 10) : top);
  if (!by) {
    return {
      result: {
        selection, total_jobs: table.total, dimension: dimensions[x].label, groups: table.rows.length,
        rows: rows.map(row => ({ label: row.label, jobs: row.jobs, percent_of_selection: pct(row.jobs, table.total) })),
        ...several, ...unknown,
      },
      figures: [{
        kind: 'bars', title, note: note(context, selection, table.total), unit: 'jobs', more: Math.max(0, table.rows.length - rows.length),
        rows: rows.map(row => ({ label: row.label, value: row.jobs, share: share(row.jobs, table.total), href: jobsOf(row.key) })),
        links, view, grains,
      }],
    };
  }
  const columns = pickGroups(by, table.columns, 6, 'jobs', false);
  const shownRows = rows.slice(0, 10);
  const counts = new Map(table.cells.map(cell => [`${cell.x}|${cell.y}`, cell.count]));
  const n = (row: string, column: string) => counts.get(`${row}|${column}`) ?? 0;
  return {
    result: {
      selection, total_jobs: table.total, rows_dimension: dimensions[x].label, columns_dimension: dimensions[by].label,
      columns: columns.map(column => ({ label: column.label, jobs: column.jobs })),
      rows: shownRows.map(row => ({
        label: row.label, jobs: row.jobs,
        cells: columns.map(column => ({ column: column.label, jobs: n(row.key, column.key), percent_of_row: pct(n(row.key, column.key), row.jobs), percent_of_column: pct(n(row.key, column.key), column.jobs) })),
      })),
      ...several, ...unknown,
    },
    figures: [{
      kind: 'table', title, note: note(context, selection, table.total), columns: columns.map(column => column.label),
      rows: shownRows.map(row => ({
        label: row.label,
        cells: columns.map(column => {
          const jobs = n(row.key, column.key);
          return { jobs, share: row.jobs >= MIN_BASE_SHARE ? share(jobs, row.jobs) : null, href: jobs ? jobsOf(row.key, { dimension: by, key: column.key }) : null };
        }),
      })),
      links, view, grains,
    }],
  };
}

async function trend(context: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const dimension = dimensionArg(args.dimension);
  const { filter, unknown } = await readToolFilter(context.db, args.filter);
  const selection = await describeSelection(context.db, filter);
  const data = await builderTrend(context.db, filter, dimension === 'month' ? null : dimension);
  const total = data.totals.reduce((sum, count) => sum + count, 0);
  return {
    result: {
      selection, months: data.months, postings_created_per_month: data.totals,
      ...(data.dimension ? { series: data.series.map(series => ({ label: series.label, postings_created_per_month: series.counts })), more_groups: data.more } : {}),
      caveat: SNAPSHOT_CAVEAT, ...unknown,
    },
    figures: [{
      kind: 'trend', title: data.dimension ? `Jobs per month by ${dimensions[data.dimension].label.toLowerCase()}` : 'Jobs per month',
      note: note(context, selection, total), months: data.months,
      series: data.dimension ? data.series.map(series => ({ label: series.label, counts: series.counts })) : [{ label: 'All jobs', counts: data.totals }],
      links: [{ label: 'Open in Builder', href: builderHref(filter, data.dimension ? { x: data.dimension, view: 'trend' } : { x: 'month' }) }, jobsLink(filter)],
      view: { href: builderHref(filter, data.dimension ? { x: data.dimension, view: 'trend' } : { x: 'month' }), target: 'result' },
      grains: grainsHref(filter, 'months', data.dimension),
    }],
  };
}

async function whatToLearn(context: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const { filter, unknown } = await readToolFilter(context.db, args.filter);
  const selection = await describeSelection(context.db, filter);
  const insights = (await insightsMetric(context.db, filter)).data;
  const beginners: Filter = { ...filter, entry: true };
  return {
    result: {
      selection, beginner_jobs: insights.learn.base,
      ...(insights.learn.status === 'too-few' ? { status: 'Too few beginner jobs in this selection to rank technologies.' } : {}),
      technologies: insights.learn.rows.map(row => ({
        label: row.label, beginner_jobs: row.count, percent_of_beginner_jobs: pct(row.count, insights.learn.base),
        percent_of_all_jobs: row.overall === null ? null : points(row.overall), times_as_often_as_in_all_jobs: row.ratio === null ? null : Math.round(row.ratio * 10) / 10,
      })),
      employers_hiring_beginners_directly: insights.beginnerEmployers.rows.map(row => ({ label: row.label, beginner_jobs: row.count })),
      ...unknown,
    },
    figures: insights.learn.rows.length ? [{
      kind: 'bars', title: 'What beginner jobs ask for', note: note(context, selection, insights.learn.base), unit: 'share', more: 0,
      rows: insights.learn.rows.map(row => ({ label: row.label, value: row.count, share: row.share, href: null })),
      links: [
        { label: 'Open in Builder', href: builderHref(filter, { x: 'plang', by: 'entry', view: 'heat', count: 'column' }) },
        { label: 'Show jobs', href: filterHref(JOBS_PATH, beginners) },
      ],
      // The closest panel on the Overview: the technologies of the same selection, beginner jobs only.
      view: { href: filterHref(OVERVIEW_PATH, filter, next => { next.entry = true; }), target: 'technologies' },
      grains: grainsHref(filter, 'skill'),
    }] : [],
  };
}

async function risingAndFalling(context: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const { filter, unknown } = await readToolFilter(context.db, args.filter);
  filter.trendMonths = args.months === 6 ? 6 : 3;
  const selection = await describeSelection(context.db, filter);
  const data = (await trendsMetric(context.db, filter)).data;
  const { p0, p1, n0, n1 } = data.periods;
  const compared = `${periodLabel(p1.from, p1.to)} against ${periodLabel(p0.from, p0.to)}`;
  if (data.status !== 'ok') {
    return { result: { selection, compared, postings_before: n0, postings_now: n1, status: 'Too few postings to compare: at least 30 per period are needed.', ...unknown }, figures: [] };
  }
  const change = (row: TrendRow) => ({ label: row.label, percent_before: points(row.p0), percent_now: points(row.p1), change_points: points(row.change), postings_before: row.k0, postings_now: row.k1 });
  const skills = [...data.skills.rising, ...data.skills.falling.slice(0, 3)];
  return {
    result: {
      selection, compared, postings_before: n0, postings_now: n1,
      rising_skills: data.skills.rising.map(change), falling_skills: data.skills.falling.map(change),
      rising_roles: data.roles.rising.map(change), falling_roles: data.roles.falling.map(change),
      note: 'Shares of the new postings in each period, so the snapshot effect on counts does not distort them; only significant changes are listed.', ...unknown,
    },
    figures: skills.length ? [{
      kind: 'bars', title: `Skills rising and falling, ${compared}`, note: note(context, selection, n0 + n1), unit: 'points', more: 0,
      rows: skills.map(row => ({ label: row.label, value: spokenNumber(row.change * 100), share: row.p1, href: null })),
      links: [{ label: 'Open the Overview', href: filterHref(OVERVIEW_PATH, filter) + '#trends' }],
      view: { href: filterHref(OVERVIEW_PATH, filter), target: 'trends' },
      grains: grainsHref(filter, 'compare'),
    }] : [],
  };
}

/** Runs one tool; an unknown tool or bad arguments come back as an error the model can read. */
export async function runTool(context: ToolContext, name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  switch (name) {
    case 'find_values': {
      const kind = kinds.find(item => item === args.kind);
      if (!kind) return { result: { error: `Unknown kind. Use one of: ${kinds.join(', ')}.` }, figures: [] };
      return { result: await findValues(context.db, kind, typeof args.text === 'string' ? args.text.slice(0, 80) : ''), figures: [] };
    }
    case 'key_figures': return keyFigures(context, args);
    case 'count_by': return countBy(context, args);
    case 'trend': return trend(context, args);
    case 'what_to_learn': return whatToLearn(context, args);
    case 'rising_and_falling': return risingAndFalling(context, args);
    default: return { result: { error: `Unknown tool ${name}.` }, figures: [] };
  }
}
