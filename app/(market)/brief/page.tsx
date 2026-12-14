import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './brief.module.css';
import { defaultEmailSections, emailSections, isEmailSection, pulseMessage } from '../../../lib/metrics/pulse-message';
import { defaultPolicy, defaultPulse, monitorSettings } from '../../../lib/monitor-settings';
import { readReportDay, swissDay } from '../../../lib/metrics/pulse-calendar';
import { Pulse } from './pulse';
import { pulseMetric, readEdition } from '../../../lib/metrics/pulse';
import { latestPolicySnapshot, policyHighlights } from '../../../lib/policy/news';
import { BriefActions, MonthSelect } from './actions';
import { Bars } from '../../components/bars';
import { AddFilters, FilterChips, filterFlags } from '../../components/filters';
import { Icon } from '../../components/icons';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { currentDataset, openDemo } from '../../../lib/data/dataset';
import { dayLabel, monthLabel, number, percent } from '../../../lib/format';
import { many, one, url, type Query } from '../../../lib/query';
import { BRIEF_CAVEAT, BRIEF_PATH, briefMetric, capitalized, type BriefData, type BriefRow } from '../../../lib/metrics/brief';
import { clearAll, filterChips, filterHref, filterOptions, OVERVIEW_PATH, type FilterChange } from '../../../lib/metrics/explorer';
import { filterQuery, readFilter } from '../../../lib/metrics/filter';
import { percentChange, pointChange } from '../../../lib/metrics/insights';
import { JOBS_PATH } from '../../../lib/metrics/jobs';

import { sendPulseTest } from '../../settings/monitor/actions';
import { previewDigest, testTransport } from '../../../lib/pulse-delivery';
import { database } from '../../../lib/data/db';

const INFO = 'A quick read on recent online demand and official policy headlines, followed by a monthly coaching report. '
  + 'Daily and weekly editions use completed Zürich dates. Monthly uses the previous calendar month.';

/**
 * The brief for coaches (docs/insights-plan.md I12): the key figures of one month, what the jobs ask for and who
 * hires beginners, as a sheet that prints on one page and copies as plain text.
 */
export default async function Brief({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const current = await currentDataset();
  const { staff } = current;
  const demoEmail = one(query, 'demoEmail') === '1' && Boolean(staff);
  const kind = demoEmail ? 'demo' : current.kind;
  const db = demoEmail ? await openDemo() : current.db;
  if (!db) return <>
    <PageHead title="Market Pulse" info={INFO} data />
    <Panel title={kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}>
      <p className="empty">The postings could not be opened on this server.</p>
    </Panel>
  </>;
  const filter = await readFilter(db, query);
  const today = swissDay();
  const day = readReportDay(one(query, 'asOf'), today);
  const edition = readEdition(one(query, 'edition'));
  const [data, pulse, archive] = await Promise.all([briefMetric(db, filter), pulseMetric(db, filter, edition, day), latestPolicySnapshot()]);
  const rules = kind === 'real' && staff?.role === 'editor' ? await monitorSettings(db, 'policy', defaultPolicy) : undefined;
  const headlines = pulse ? policyHighlights(pulse.days, 3, archive, pulse.end, rules) : policyHighlights(30, 3, archive, undefined, rules);
  const settings = staff?.role === 'editor' ? await monitorSettings(await database(), 'pulse', defaultPulse) : null;
  const requestedSections = many(query, 'section').filter(isEmailSection);
  const sections = requestedSections.length ? requestedSections : settings?.sections ?? defaultEmailSections;
  const message = pulseMessage({ real: kind === 'real', pulse, headlines, coaching: data, sections });
  const view = { ...filterQuery(filter), edition, asOf: day, demoEmail: demoEmail ? '1' : undefined };
  const viewHref = url(BRIEF_PATH, view);
  const link = (change: FilterChange) => filterHref(BRIEF_PATH, filter, change, { edition, asOf: day === today ? undefined : day, demoEmail: view.demoEmail, section: sections });
  const chips = await filterChips(db, filter, link);
  const options = await filterOptions(db);
  const months = data.months.map(month => ({ value: month, label: monthLabel(month), href: link(next => { next.from = month; next.to = month; }) }));
  const scope = filterQuery({ ...filter, from: data.period.from, to: data.period.to });

  return <>
    <PageHead title="Market Pulse" info={INFO} data={!demoEmail}><BriefActions text={message.text} />
      {demoEmail && <span className="data-badge" data-kind="demo">Demo data</span>}
      {settings && <Link href="/settings/monitor#recipients" className="button quiet">Email recipients & schedule</Link>}
    </PageHead>
    <Pulse data={pulse} edition={edition} query={{ ...query, status: undefined }} headlines={headlines} />
    <details className={s.email} id="email-preview" open={Boolean(demoEmail || requestedSections.length || one(query, 'status'))} data-print="hide">
      <summary>Email preview</summary>
      <p>Choose which parts of this view to include. The email uses the same reporting window, filters and data shown in this preview.</p>
      {settings && !demoEmail && <p><Link href={url(BRIEF_PATH, view, { demoEmail: '1', section: sections }) + '#email-preview'}>Open demo view to send a test email</Link></p>}
      <form action="/brief#email-preview" className={s.emailControls}>
        {Object.entries(view).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).filter(Boolean)
          .map(item => <input key={`${name}:${item}`} type="hidden" name={name} value={item} />))}
        <fieldset><legend>Email content</legend>
          {defaultEmailSections.map(section => <label key={section}><input type="checkbox" name="section" value={section} defaultChecked={sections.includes(section)} /> {emailSections[section]} </label>)}
        </fieldset>
        <button type="submit">Update email preview</button>
      </form>
      {one(query, 'status') && <p role="status">{one(query, 'status') === 'sent' ? 'The email service accepted the test message.' : one(query, 'status') === 'preview-changed' ? 'The report changed after you opened the preview. Check this updated preview and send it again.' : 'The test was not sent. Check the recipient, mail settings or recent delivery.'}</p>}
      <iframe title="Market Pulse email rendering" srcDoc={message.html} sandbox="" className={s.emailFrame} />
      {settings && demoEmail && <form action={sendPulseTest} className={s.emailControls}>
        <input name="fromPreview" type="hidden" value="1" />
        <input name="previewDigest" type="hidden" value={previewDigest(message.html)} />
        <input name="view" type="hidden" value={viewHref.split('?')[1] ?? ''} />
        <input name="frequency" type="hidden" value={edition} />
        <input name="day" type="hidden" value={day} />
        {sections.map(section => <input key={section} name="section" type="hidden" value={section} />)}
        <label>Test email address <input type="email" name="to" required maxLength={254} /></label>
        <button disabled={!testTransport()}>Send this preview</button>
      </form>}
    </details>
    <section className={s.bar} aria-label="Filters" data-print="hide">
      <label className={s.month}><span>Month</span>
        <MonthSelect value={data.period.from === data.period.to ? data.period.from : data.period.label} options={months} /></label>
      <noscript><nav className={s.months} aria-label="Months">{months.map(month => <a key={month.value} href={month.href}>{month.label}</a>)}</nav></noscript>
      <AddFilters action={BRIEF_PATH} keep={{ ...filterQuery(filter), edition, asOf: day === today ? undefined : day, demoEmail: view.demoEmail, section: sections }} filter={filter} options={options} keys={['canton', 'role', 'occ', 'skill']} />
      <FilterChips chips={chips} flags={filterFlags(filter, link)} clearHref={link(clearAll)} />
    </section>
    <Sheet data={data} links={<>
      <Link className="button quiet" href={url(OVERVIEW_PATH, scope)} prefetch={false}>Open the Overview<Icon name="arrow" size={15} className="go" /></Link>
      {data.figures.jobs.total > 0 && <Link className="button quiet" href={url(JOBS_PATH, scope)} prefetch={false}>Show the jobs<Icon name="arrow" size={15} className="go" /></Link>}
    </>} />
  </>;
}

function Sheet({ data, links }: { data: BriefData; links: ReactNode }) {
  const { jobs, employers, entry, reach } = data.figures;
  const growth = percentChange(jobs.created);
  const before = data.period.previous;
  return <article className={s.sheet} aria-label={`Brief for ${data.period.label}`} data-sheet>
    <header className={s.head}>
      <div>
        <p className={s.kicker}>Market Radar · brief for coaches</p>
        <h2>{data.period.label}</h2>
        <p className={s.selection}>{capitalized(data.selection)}</p>
      </div>
      <div className={s.meta}>
        <p>{capitalized(data.source.label)}<br />as of {dayLabel(data.source.asOf)}</p>
        <div className={s.links} data-print="hide">{links}</div>
      </div>
    </header>

    {jobs.total === 0 ? <p className={s.none}>No new IT postings in {data.period.label} for this selection. Choose another month or remove a filter.</p> : <>
      <section className={s.figures} aria-label="Key figures">
        <Figure label="New IT postings" value={number(jobs.total)}
          sub={growth === null ? `too few in ${before} to compare` : `${signedPercent(growth)} against ${before}`} />
        <Figure label="Employers hiring directly" value={number(employers.total)} sub="with new postings, agencies left out" />
        <Figure label="Open to beginners" value={percent(entry.share, entry.base)}
          sub={`${number(entry.count)} of ${number(entry.base)} postings${points(pointChange(entry.change), before)}`} />
        <Figure label="For our learners" value={percent(reach.share, reach.base)}
          sub={`${number(reach.count)} of ${number(reach.base)} postings${points(pointChange(reach.change), before)}`} />
      </section>

      <div className={s.grid}>
        <Block title="Roles with the most new postings" note={`Share of the ${number(jobs.total)} new postings.`}>
          <Bars rows={barRows(data.roles)} base={jobs.total} caption="Roles with the most new postings" top={10} />
        </Block>
        <Block title="Technologies asked most" note="Programming languages and tools, share of all new postings.">
          <Bars rows={barRows(data.technologies)} base={jobs.total} caption="Technologies asked most" top={10} />
        </Block>
        <Block title="What beginner jobs ask for" note={`Technologies in the ${number(data.learn.base)} new postings open to beginners.`}>
          {data.learn.rows.length
            ? <Bars rows={data.learn.rows.map(row => ({ key: row.id, label: row.label, count: row.count, share: row.share }))} base={data.learn.base}
              caption="What beginner jobs ask for" top={10} />
            : <p className="empty">Too few beginner postings this month to say.</p>}
        </Block>
        <Block title="Employers hiring beginners directly" note={`Share of the ${number(data.employers.base)} beginner postings employers placed themselves.`}>
          {data.employers.rows.length
            ? <Bars rows={data.employers.rows.map(row => ({ key: row.id, label: row.label, count: row.count, share: data.employers.base ? row.count / data.employers.base : null }))}
              base={data.employers.base} caption="Employers hiring beginners directly" top={10} />
            : <p className="empty">No employer posted a beginner job directly this month.</p>}
        </Block>
      </div>
    </>}

    {data.rising && data.rising.rows.length > 0 && <Block title="Skills on the rise" note={`Share of new postings, ${data.rising.label}. Only clear changes are listed.`}>
      <ul className={s.rising}>
        {data.rising.rows.slice(0, 6).map(row => <li key={row.id}>
          <span>{row.label}</span>
          <span className={s.shares}>{Math.round(row.p0 * 100)}% → <b>{Math.round(row.p1 * 100)}%</b></span>
          <span className={s.up}>+{Math.round((row.p1 - row.p0) * 1000) / 10} pp</span>
        </li>)}
      </ul>
    </Block>}

    <footer className={s.caveat}>{BRIEF_CAVEAT}</footer>
  </article>;
}

function Figure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className={s.figure}><span>{label}</span><strong>{value}</strong><small>{sub}</small></div>;
}

function Block({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return <section className={s.block} aria-label={title}><h3>{title}</h3><p>{note}</p>{children}</section>;
}

const barRows = (rows: BriefRow[]) => rows.map(row => ({ key: row.label, label: row.label, count: row.jobs, share: row.share }));
const signedPercent = (value: number) => {
  const shown = Math.round(value * 100);
  return `${shown > 0 ? '+' : shown < 0 ? '−' : '±'}${Math.abs(shown)}%`;
};
const points = (value: number | null, before: string) => {
  if (value === null) return '';
  const shown = Math.round(value * 1000) / 10;
  return ` · ${shown > 0 ? '+' : shown < 0 ? '−' : '±'}${Math.abs(shown)} pp against ${before}`;
};
