import Link from 'next/link';
import type { PolicyRules } from '../../../lib/monitor-settings';
import { dayLabel } from '../../../lib/format';
import { one, url, type Query } from '../../../lib/query';
import { latestPolicySnapshot, policyNews, policySources, sourceById, topics, type News } from '../../../lib/policy/news';
import s from './newsroom.module.css';

const semDirectory = 'https://www.sem.admin.ch/de/kantonale-migrations-und-arbeitsmarktbehoerden';

export function Headline({ item }: { item: News }) {
  return <article className={s.story}>
    <p className={s.meta}>{sourceById.get(item.source)?.name} · <time dateTime={item.date}>{dayLabel(item.date)}</time></p>
    <h3><a href={item.url} target="_blank" rel="noreferrer">{item.title} <span aria-hidden="true">↗</span></a></h3>
    {item.note && <p>{item.note}</p>}
    <span className={s.tag}>{topics[item.topic]}</span>
    {item.priority && <span className={s.priority}>Priority</span>}
  </article>;
}

export async function Newsroom({ query, rules }: { query: Query; rules?: PolicyRules }) {
  const selectedSource = one(query, 'source');
  const geography = one(query, 'geo');
  const topic = one(query, 'topic');
  const period = one(query, 'days');
  const days = period === '30' || period === '90' ? Number(period) : 365;
  const newest = one(query, 'order') === 'newest';
  const important = one(query, 'priority') === '1';
  const policySnapshot = await latestPolicySnapshot();
  const all = policyNews(undefined, days, policySnapshot, rules);
  const annual = policyNews(undefined, 365, policySnapshot, rules);
  const visible = all.filter(item =>
    (!selectedSource || item.source === selectedSource)
    && (!geography || sourceById.get(item.source)?.geo === geography)
    && (!topic || item.topic === topic)
    && (!important || item.priority));
  const featured = newest ? visible : [...visible].sort((a, b) => Number(b.priority) - Number(a.priority));
  const regionCodes = [...new Set(policySources.map(source => source.geo))].sort();
  const active = policySources.filter(source => source.monitor).length;
  const healthy = Object.values(policySnapshot.checks).filter(check => check.status === 'ok').length;

  return <section className={s.room} aria-labelledby="policy-news">
    <header className={s.hero}>
      <div><p className={s.eyebrow}>Swiss migration & integration</p>
        <h2 id="policy-news">Policy watch</h2>
        <p>Follow official changes in asylum, work access, training and integration. Open a headline to read the original publication.</p>
      </div>
      <dl className={s.metrics}>
        <div><dt>Indexed updates</dt><dd>{all.length}</dd></div>
        <div><dt>Cantons in directory</dt><dd>{regionCodes.length - 1}</dd></div>
        <div><dt>Sources checked successfully</dt><dd>{healthy}/{active}</dd></div>
      </dl>
    </header>

    <div className={s.toolbar}>
      <form action="/policy" className={s.filters}>
        <label>Area<select name="geo" defaultValue={geography}><option value="">All Switzerland</option><option value="CH">Federal</option>
          {regionCodes.filter(code => code !== 'CH').map(code => <option key={code} value={code}>{sourceById.get(code.toLowerCase())?.name.split(' · ')[0] ?? code}</option>)}</select></label>
        <label>Publisher<select name="source" defaultValue={selectedSource}><option value="">All publishers</option>
          {policySources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}</select></label>
        <label>Topic<select name="topic" defaultValue={topic}><option value="">All topics</option>
          {Object.entries(topics).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>Archive<select name="days" defaultValue={String(days)}><option value="365">Past year</option><option value="90">Past 90 days</option><option value="30">Past 30 days</option></select></label>
        <label>Sort<select name="order" defaultValue={newest ? 'newest' : 'priority'}><option value="priority">Priority first</option><option value="newest">Newest first</option></select></label>
        <label className={s.check}><input type="checkbox" name="priority" value="1" defaultChecked={important} /> Priority only</label>
        <button type="submit">Apply filters</button>
        <Link href="/policy" className="button quiet">Reset</Link>
      </form>
      <p className={s.meta}>{visible.length} matching updates · {policySnapshot.checkedAt ? `Last collection ${dayLabel(policySnapshot.checkedAt.slice(0, 10))}` : 'Curated snapshot'}
        {' · '}Priority reflects relevance to coaching and access to work or training.</p>
    </div>

    <details className={s.directory} open={Boolean(selectedSource)}>
      <summary>Source directory <span>{policySources.length} sources · all 26 cantons</span></summary>
      <p><a href={semDirectory}>Find the cantonal migration and labour authorities at SEM ↗</a>. Directory links also cover sources with no automated monitor.</p>
      <div className={s.sources}>{policySources.filter(source => !geography || source.geo === geography).map(source => {
        const check = policySnapshot.checks[source.id];
        return <article className={s.source} key={source.id}>
          <span className={s.tag}>{source.geo === 'CH' ? 'Federal' : source.geo}</span>
          <h3><a href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a></h3>
          <p>{source.scope}</p>
          {source.authority && <p><a href={source.authority} target="_blank" rel="noreferrer">Migration authority ↗</a></p>}
          <p className={s.meta}>{source.monitor ? check ? ({ ok: 'Checked', partial: 'Partial check', error: 'Check unavailable' })[check.status] : 'Awaiting first check' : 'Directory link'}</p>
          <Link href={url('/policy', { source: source.id, days: '365' })}>Indexed articles ({annual.filter(item => item.source === source.id).length}) →</Link>
        </article>;
      })}</div>
    </details>
    <div className={s.stories}>
      {featured.length ? featured.map(item => <Headline key={item.url} item={item} />) :
        <p>No indexed articles match these filters. Publisher archives may contain additional articles.</p>}
    </div>

  </section>;
}
