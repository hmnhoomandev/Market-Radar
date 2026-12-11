// AI Radar's Grains (docs/radar-plan.md E10): one grain per job of a figure's selection. The server sends the jobs
// as short records (lib/radar/grain-data.ts); the stage places them by scene and lights the jobs a cue names. The
// numbers spoken come from the tools; the stage counts its grains from these records, and tests/grains.test.ts
// checks that both agree. No server imports: the page uses this file.

export const GRAINS_PATH = '/api/radar/grains';

/**
 * The scenes: all jobs in one cloud (key figures, and groups where a job can have several values, such as skills,
 * lit inside it), the jobs on the map by canton, the jobs in groups of one dimension, the jobs by created month,
 * beginner jobs beside the others (a technology lit in both), and two periods side by side (what rises and falls).
 */
export const GRAIN_SCENES = ['all', 'map', 'groups', 'months', 'skill', 'compare'] as const;
export type GrainScene = typeof GRAIN_SCENES[number];
export const isGrainScene = (value: string): value is GrainScene => (GRAIN_SCENES as readonly string[]).includes(value);

/**
 * One job. `at`: its place in the scene (an index into `places`, -1 when the scene leaves it out); `side`: its half
 * of a side-by-side scene; `lit`: the figure rows it counts under (indices into `labels`); `title` for the tip.
 */
export type GrainJob = { id: string; title: string; at: number; side: number; lit: number[] };
/** A place of the scene: a group, a canton (key = its code) or a month (key = YYYY-MM). */
export type GrainPlace = { key: string; label: string };
export type GrainData = {
  scene: GrainScene;
  /** The places in display order; in groups the last one holds the jobs of all smaller groups. */
  places: GrainPlace[];
  /** The two halves of a side-by-side scene (skill, compare); empty otherwise. */
  sides: string[];
  /** Every row label a grain can be lit under. */
  labels: string[];
  jobs: GrainJob[];
  /** Jobs left out above the limit (one grain per job is drawn for up to GRAIN_LIMIT jobs). */
  more: number;
};

/** Up to this many jobs are drawn as grains. */
export const GRAIN_LIMIT = 5000;
/** In the groups scene: this many largest groups get a place of their own, the rest share the last place. */
export const GRAIN_GROUPS = 9;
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
