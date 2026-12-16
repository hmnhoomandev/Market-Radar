import type { Connection } from '../data/db';
import { dayLabel, number } from '../format';
import { hardSkillRowsSql, jobsCte, Params, type Filter } from './filter';
import { technologySql } from './insights';
import { isFrequency, reportWindow, shiftDay } from './pulse-calendar';
import { metricSource } from './index';

export const editions = { daily: 1, weekly: 7, 'ten-day': 10, monthly: 30 } as const;
export type Edition = keyof typeof editions;

export function readEdition(raw: string | undefined): Edition {
  return raw && Object.hasOwn(editions, raw) ? raw as Edition : 'weekly';
}

export async function pulseMetric(db: Connection, filter: Filter, edition: Edition, today?: string) {
  const source = await metricSource(db);
  const asOf = source.asOf;
  if (!asOf) return null;
  const { start, end } = isFrequency(edition) ? reportWindow(edition, today)
    : { start: shiftDay(asOf, -9), end: asOf };
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  const previousStart = edition === 'monthly' ? reportWindow('monthly', start).start : shiftDay(start, -days);
  const coveredThrough = asOf < end ? asOf : end;
  const params = new Params();
  const cte = jobsCte(filter, params, ['period']);
  const first = params.add(previousStart);
  const last = params.add(coveredThrough);
  const { rows } = await db.query<{ day: string; jobs: number; beginners: number }>(`WITH ${cte},
    dated AS (SELECT (created_at AT TIME ZONE 'Europe/Zurich')::date AS day, is_entry_level FROM j)
    SELECT day::text, count(*)::int AS jobs, count(*) FILTER (WHERE is_entry_level IS TRUE)::int AS beginners
    FROM dated WHERE day BETWEEN ${first}::date AND ${last}::date
    GROUP BY day ORDER BY day`, params.values);
  const byDay = new Map(rows.map(row => [row.day, row]));
  const daily = Array.from({ length: days }, (_, index) => {
    const day = shiftDay(start, index);
    return { ...(byDay.get(day) ?? { day, jobs: 0, beginners: 0 }), covered: day <= coveredThrough };
  });
  const jobs = daily.reduce((total, day) => total + day.jobs, 0);
  const beginners = daily.reduce((total, day) => total + day.beginners, 0);
  const previous = rows.filter(row => row.day < start).reduce((total, row) => total + row.jobs, 0);
  const rankedParams = new Params();
  const rankedCte = jobsCte(filter, rankedParams, ['period']);
  const scope = `WITH ${rankedCte}, current_jobs AS (
    SELECT id, role_family_id FROM j WHERE (created_at AT TIME ZONE 'Europe/Zurich')::date
      BETWEEN ${rankedParams.add(start)}::date AND ${rankedParams.add(coveredThrough)}::date
  )`;
  const [roles, skills] = await Promise.all([
    db.query<{ label: string; jobs: number }>(`${scope}
      SELECT coalesce(f.label_en, 'Unknown') AS label, count(*)::int AS jobs
      FROM current_jobs j LEFT JOIN radar_role_family_catalog f ON f.id = j.role_family_id
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 3`, rankedParams.values),
    db.query<{ label: string; jobs: number }>(`${scope}
      SELECT radar_label(k.label_en) AS label, count(DISTINCT h.job_id)::int AS jobs
      FROM current_jobs j JOIN (${hardSkillRowsSql}) h ON h.job_id = j.id
      JOIN radar_skills k ON k.id = h.skill_id WHERE ${technologySql('both')}
      GROUP BY k.id, k.label_en ORDER BY 2 DESC, 1 LIMIT 3`, rankedParams.values),
  ]);
  return { start, end, days, daily, jobs, beginners, previous, asOf, complete: asOf >= end, roles: roles.rows, skills: skills.rows };
}

export type PulseData = NonNullable<Awaited<ReturnType<typeof pulseMetric>>>;

export function pulseText(data: PulseData | null) {
  if (!data) return 'No dated posting snapshot is available.';
  const period = data.start === data.end ? dayLabel(data.end) : `${dayLabel(data.start)} to ${dayLabel(data.end)}`;
  if (data.asOf < data.start) return `Observed online demand · ${period}\nNo postings snapshot covers this period. Latest snapshot: ${dayLabel(data.asOf)}.`;
  return [
    `Observed online demand · ${period}`,
    data.complete ? `${number(data.jobs)} new IT postings · ${number(data.previous)} in the preceding period`
      : `Snapshot through ${dayLabel(data.asOf)}. ${number(data.jobs)} postings in the available portion of the requested period.`,
    `${number(data.beginners)} marked open to beginners`,
    data.roles.length ? `Top roles: ${data.roles.map(role => `${role.label} (${number(role.jobs)})`).join(', ')}` : '',
    data.skills.length ? `Top technologies: ${data.skills.map(skill => `${skill.label} (${number(skill.jobs)})`).join(', ')}` : '',
  ].filter(Boolean).join('\n');
}
