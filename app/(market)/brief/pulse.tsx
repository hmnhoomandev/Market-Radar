import Link from 'next/link';
import { dayLabel, number } from '../../../lib/format';
import { editions, type Edition, type PulseData } from '../../../lib/metrics/pulse';
import { type News, sourceById } from '../../../lib/policy/news';
import { url, type Query } from '../../../lib/query';
import s from './pulse.module.css';

const labels: Record<Edition, string> = { daily: '1 day', weekly: '7 days', 'ten-day': '10 days', monthly: '30 days' };

export function Pulse({ data, edition, query, headlines }: {
  data: PulseData | null; edition: Edition; query: Query; headlines: News[];
}) {
  const maximum = Math.max(1, ...data?.daily.map(day => day.jobs) ?? []);
  return <section className={s.pulse} aria-label="Market and policy at a glance" data-print="hide">
    <div className={s.market}>
      <header><div><p className={s.eyebrow}>Observed online demand</p><h2>Market at a glance</h2></div>
        <nav aria-label="Market pulse reporting window">{(Object.keys(editions) as Edition[]).map(key =>
          <Link key={key} href={url('/brief', { ...query, edition: key })} aria-current={key === edition ? 'page' : undefined}>
            {labels[key]}</Link>)}</nav>
      </header>
      {data ? <>
        <p className={s.period}>{dayLabel(data.start)}{data.start !== data.end && ` – ${dayLabel(data.end)}`} · Through the latest dataset snapshot</p>
        <div className={s.metrics}>
          <div><strong>{number(data.jobs)}</strong><span>New IT postings</span></div>
          <div><strong>{number(data.previous)}</strong><span>Previous {data.days}-day window</span></div>
          <div><strong>{number(data.beginners)}</strong><span>Open to beginners</span></div>
        </div>
        <div className={s.bars} aria-hidden="true">{data.daily.map(day =>
          <span key={day.day} style={{ height: `${Math.max(4, day.jobs / maximum * 100)}%` }} title={`${day.day}: ${day.jobs}`} />)}</div>
        <details className={s.breakdown}><summary>Daily counts</summary>
          <ul>{data.daily.map(day => <li key={day.day}>{dayLabel(day.day)} · {number(day.jobs)} new postings</li>)}</ul></details>
        {!!data.skills.length && <p className={s.roles}>Top technologies · {data.skills.map(skill => `${skill.label} (${number(skill.jobs)})`).join(' · ')}</p>}
        {!!data.roles.length && <p className={s.roles}>Top roles · {data.roles.map(role => `${role.label} (${number(role.jobs)})`).join(' · ')}</p>}
      </> : <p>No dated posting snapshot is available.</p>}
    </div>
    <aside className={s.news}>
      <p className={s.eyebrow}>Refugees, migration & access to work</p>
      <h2>Policy headlines</h2>
      {headlines.length ? <ul>{headlines.map(item => <li key={item.url}>
        <a href={item.url} target="_blank" rel="noreferrer">{item.title} ↗</a>
        <small>{sourceById.get(item.source)?.name} · {dayLabel(item.date)}</small>
      </li>)}</ul> : <p>No indexed headlines in the last 30 days.</p>}
      <Link href="/policy">Open People & policy →</Link>
    </aside>
  </section>;
}
