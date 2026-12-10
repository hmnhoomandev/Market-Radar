// Formatting for the pages: Swiss-style numbers (1'234), shares, months and dates, in one place so every page
// writes them the same way.

import { MIN_BASE_SHARE } from './metrics/constants';

export const number = (value: number) => new Intl.NumberFormat('en-CH').format(value);

/** "1 job", "2 jobs". */
export const jobsLabel = (count: number) => `${number(count)} ${count === 1 ? 'job' : 'jobs'}`;

/** A share in whole percent, or a dash when the base is below the small-number threshold (metrics §1.5). */
export const percent = (share: number | null, base: number) => {
  if (share === null || base < MIN_BASE_SHARE) return '–';
  return share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`;
};

const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);
// Month names come from en-US, which writes "Sep" where en-CH and en-GB write "Sept".
/** A month (YYYY-MM) as "Dec 2026". */
export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(monthDate(month));
/** A month (YYYY-MM) as "Dec". */
export const shortMonth = (month: string) => new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(monthDate(month));
/** "Dec 2026", "Jun – Nov 2026", or "Nov 2025 – Jan 2026". */
export const periodLabel = (from: string, to: string) => {
  if (from === to) return monthLabel(from);
  return from.slice(0, 4) === to.slice(0, 4) ? `${shortMonth(from)} – ${monthLabel(to)}` : `${monthLabel(from)} – ${monthLabel(to)}`;
};

/** A calendar date (YYYY-MM-DD) as "1 Dec 2026". */
export const dayLabel = (date: string | null) => (date
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`))
  : 'unknown date');
