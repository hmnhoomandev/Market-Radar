// Quality flags and the Swiss calendar (docs/data-model.md §6). Every age rule uses the as-of date of the
// ingest, not today, so results are reproducible (docs/metrics.md §1.1).

import type { QualityFlag } from '../../domain/vocabulary';

export const STALE_DAYS = 365;
export const MULTI_REGION_CANTONS = 3;

const zurich = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The Europe/Zurich calendar date of a timestamp, as YYYY-MM-DD. */
export const zurichDate = (value: Date | string) => zurich.format(new Date(value));

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

export function isStale(createdAt: Date | string, asOf: string) {
  return dayNumber(asOf) - dayNumber(zurichDate(createdAt)) > STALE_DAYS;
}

export function qualityFlags(job: { createdAt: Date | string; cantons: number; postingLanguage: string | null }, asOf: string): QualityFlag[] {
  const flags: QualityFlag[] = [];
  if (isStale(job.createdAt, asOf)) flags.push('stale');
  if (job.cantons > MULTI_REGION_CANTONS) flags.push('multi_region');
  if (job.cantons === 0) flags.push('no_location');
  if (!job.postingLanguage) flags.push('language_unknown');
  return flags;
}
