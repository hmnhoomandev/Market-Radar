// AI Radar's Grains (docs/radar-plan.md E10, docs/radar-refine-plan.md F8, F9): one grain per job of a figure's selection. The server sends the jobs
// as short records (lib/radar/grain-data.ts); the stage places them by scene and lights the jobs a cue names. The
// numbers spoken come from the tools; the stage counts its grains from these records, and tests/grains.test.ts
// checks that both agree. No server imports: the page uses this file.

export const GRAINS_PATH = '/api/radar/grains';

/**
 * The scenes: all jobs in one cloud (key figures), the jobs on the map by canton, horizontal bars built of grains
 * (the groups of a dimension, and the technologies of beginner jobs), the jobs by created month, and for each skill
 * that rises or falls a bar for the earlier period and one for the later. `skill` is only asked for: it comes as bars.
 */
export const GRAIN_SCENES = ['all', 'map', 'groups', 'months', 'skill', 'compare'] as const;
export type GrainScene = typeof GRAIN_SCENES[number];
export const isGrainScene = (value: string): value is GrainScene => (GRAIN_SCENES as readonly string[]).includes(value);

/**
 * One grain. `at`: its place in the scene (an index into `places`, -1 when the scene leaves it out); `side`: its
 * period in a comparison; `lit`: the figure rows it counts under (indices into `labels`); `title` for the tip. In
 * bars a job has a grain in every bar it counts in: `job` is then the posting and `id` the grain.
 */
export type GrainJob = { id: string; job?: string; title: string; at: number; side: number; lit: number[] };
/** A place of the scene: a group, a canton (key = its code) or a month (key = YYYY-MM). */
export type GrainPlace = { key: string; label: string };
export type GrainData = {
  scene: GrainScene;
  /** The places in display order: bars (in a comparison two per skill, earlier then later), cantons or months. */
  places: GrainPlace[];
  /** The two periods of a comparison; empty otherwise. */
  sides: string[];
  /** Every row label a grain can be lit under. */
  labels: string[];
  jobs: GrainJob[];
  /** Bars: the jobs a share is counted of. */
  base?: number;
  /** Comparison: the jobs of each period, which its bars are shares of. */
  totals?: number[];
  /** Bars: whether a job can stand in several of them. */
  repeats?: boolean;
  /** true: the visitor has no job lists, so a grain has no title and opens nothing. */
  closed?: boolean;
  /** Jobs left out above the limit (one grain per job is drawn for up to GRAIN_LIMIT jobs). */
  more: number;
};

/** Up to this many jobs are drawn as grains. */
export const GRAIN_LIMIT = 5000;
export const OTHER_PLACE = 'other';

/** How many grains count under a row label, on one side or at one place when given: the number the figure says. */
export function grainCount(data: GrainData, label: string, where: { side?: number; at?: number } = {}): number {
  const index = data.labels.indexOf(label);
  if (index < 0) return 0;
  return data.jobs.filter(job => job.lit.includes(index) && (where.side === undefined || job.side === where.side)
    && (where.at === undefined || job.at === where.at)).length;
}

/** The grains of a page's filter in one cloud (the stage before any answer): the page's query, scene "all". */
export function pageGrains(page: string): string {
  const url = new URL(page, 'http://site.local');
  url.searchParams.set('grains', 'all');
  return GRAINS_PATH + url.search;
}

/** Where a grain's job opens. */
export const jobHref = (id: string) => `/jobs/${encodeURIComponent(id)}`;
