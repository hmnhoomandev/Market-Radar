import { briefText, type BriefData } from './brief';
import { dayLabel, number } from '../format';
import type { PulseData } from './pulse';
import { type News, sourceById } from '../policy/news';
import type { DatasetKind } from '../data/dataset';

/** The licence of the public data asks for its source to be named wherever it is shown. */
const dataLabels: Record<DatasetKind, string> = {
  real: 'Staff data', open: 'Public data · Headcount Labs, ODbL 1.0', demo: 'Demo data · synthetic job postings',
};

export const emailSections = {
  market: 'Market figures and reporting period',
  daily: 'Daily counts and chart',
  roles: 'Top roles',
  skills: 'Top technologies',
  policy: 'Policy headlines',
  coaching: 'Monthly coaching sheet',
} as const;
export type EmailSection = keyof typeof emailSections;
export const defaultEmailSections = Object.keys(emailSections) as EmailSection[];
export function isEmailSection(value: string): value is EmailSection {
  return Object.hasOwn(emailSections, value);
}

const escape = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

export function pulseMessage({ kind, pulse, headlines, coaching, href, sections = defaultEmailSections }: {
  kind: DatasetKind; pulse: PulseData | null; headlines: News[]; coaching?: BriefData; href?: string; sections?: EmailSection[];
}) {
  const label = dataLabels[kind];
  const period = pulse && (pulse.start === pulse.end ? dayLabel(pulse.end) : `${dayLabel(pulse.start)} – ${dayLabel(pulse.end)}`);
  const lines = [`Market Pulse · ${label}`, period || 'Reporting period unavailable'];
  const blocks: string[] = [];
  const block = (name: string, rows: string[], markup?: string) => {
    lines.push('', name, ...rows);
    blocks.push(`<div style="padding:16px 18px;border-bottom:1px solid #cddbd1"><h2 style="font-size:17px;margin:0 0 8px">${escape(name)}</h2>${markup ?? rows.map(row => `<p style="margin:4px 0">${escape(row)}</p>`).join('')}</div>`);
  };

  if (sections.includes('market')) {
    const covered = pulse && pulse.asOf >= pulse.start;
    block('Market at a glance', pulse ? [
      pulse.complete ? `Snapshot ${dayLabel(pulse.asOf)}` : `Partial coverage · snapshot through ${dayLabel(pulse.asOf)}`,
      `New IT postings: ${covered ? number(pulse.jobs) : '—'}`,
      `Previous period: ${pulse.complete ? number(pulse.previous) : '—'}`,
      `Open to beginners: ${covered ? number(pulse.beginners) : '—'}`,
    ] : ['No dated posting snapshot is available.']);
  }

  if (sections.includes('daily') && pulse) {
    const maximum = Math.max(1, ...pulse.daily.map(day => day.jobs));
    const days = pulse.daily.map(day => ({
      name: dayLabel(day.day), total: day.covered ? number(day.jobs) : 'Outside snapshot coverage',
      width: day.covered ? Math.round(100 * day.jobs / maximum) : 0,
    }));
    block('Daily counts', days.map(day => `${day.name} · ${day.total}`),
      `<table width="100%" style="font-size:13px;border-collapse:collapse"><tbody>${days.map(day =>
        `<tr><td style="padding:3px;width:100px">${escape(day.name)}</td><td style="padding:3px;width:70px">${escape(day.total)}</td><td style="padding:3px"><table role="presentation" width="${day.width}%" style="border-collapse:collapse;background:#57976b"><tr><td height="8"></td></tr></table></td></tr>`).join('')}</tbody></table>`);
  }

  if (sections.includes('roles') && pulse?.roles.length) block('Top roles', pulse.roles.map(row => `${row.label} · ${number(row.jobs)}`));
  if (sections.includes('skills') && pulse?.skills.length) block('Top technologies', pulse.skills.map(row => `${row.label} · ${number(row.jobs)}`));
  if (sections.includes('policy')) block('Policy headlines',
    headlines.length ? headlines.flatMap(item => [`${item.title} · ${sourceById.get(item.source)?.name ?? ''} · ${dayLabel(item.date)}`, item.url]) : ['No indexed headlines in this edition’s policy window.'],
    headlines.length ? headlines.map(item => `<p style="margin:0 0 12px"><a style="color:#174634" href="${escape(item.url)}">${escape(item.title)}</a><br><small>${escape(sourceById.get(item.source)?.name ?? '')} · ${escape(dayLabel(item.date))}</small></p>`).join('') : undefined);
  if (sections.includes('coaching') && coaching) block('Monthly coaching sheet', briefText(coaching).split('\n'));
  if (href) {
    lines.push('', `Open Market Pulse: ${href}`);
    blocks.push(`<p style="padding:0 18px"><a style="color:#174634" href="${escape(href)}">Open Market Pulse</a></p>`);
  }
  return {
    text: lines.join('\n'),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#eff3ef;color:#19372d;font-family:Arial,sans-serif"><div style="max-width:640px;margin:0 auto;background:#fff"><div style="padding:20px 18px;background:#123a30;color:#fff"><h1 style="margin:0 0 8px;font-size:25px">Market Pulse</h1><p style="margin:0">${escape(label)} · ${escape(period || 'Reporting period unavailable')}</p></div>${blocks.join('')}</div></body></html>`,
  };
}
