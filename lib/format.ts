// Number formatting for the pages: Swiss style, 1'234.

export const number = (value: number) => new Intl.NumberFormat('en-CH').format(value);

/** A calendar date (YYYY-MM-DD) as "1 Dec 2026". */
export const dayLabel = (date: string | null) => (date
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`))
  : 'unknown date');
