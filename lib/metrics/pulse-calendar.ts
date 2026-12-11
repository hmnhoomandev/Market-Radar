export const reportFrequencies = ['daily', 'weekly', 'monthly'] as const;
export type Frequency = typeof reportFrequencies[number];

export function swissDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function shiftDay(day: string, days: number) {
  const value = new Date(`${day}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function reportWindow(frequency: Frequency, today = swissDay()) {
  if (frequency === 'monthly') {
    const end = shiftDay(`${today.slice(0, 7)}-01`, -1);
    return { start: `${end.slice(0, 7)}-01`, end };
  }
  return { start: shiftDay(today, frequency === 'daily' ? -1 : -7), end: shiftDay(today, -1) };
}

export function reportDue(frequency: Frequency, day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  return frequency === 'daily' || (frequency === 'weekly' ? date.getUTCDay() === 1 : date.getUTCDate() === 1);
}

export function isFrequency(raw: string): raw is Frequency {
  return reportFrequencies.some(frequency => frequency === raw);
}

export function readReportDay(value: string, today = swissDay()) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= shiftDay(today, -365)
    && value <= today && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value ? value : today;
}
