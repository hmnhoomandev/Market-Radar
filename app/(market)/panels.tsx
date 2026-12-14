import Link from 'next/link';
import s from './overview.module.css';
import { CantonMap } from './canton-map';
import { Bars } from '../components/bars';
import { Panel, Segmented } from '../components/panel';
import { SourceLine } from '../components/source-line';
import { jobsLabel, monthLabel, number, percent, periodLabel, shortMonth } from '../../lib/format';
import { MIN_BASE_SHARE } from '../../lib/metrics/constants';
import { addMonths, OTHER_PROFESSIONAL, SNAPSHOT_CAVEAT, type MetricResult, type TrendRow } from '../../lib/metrics';
import { SQL, type overviewMetrics } from '../../lib/metrics/insights';
import type { Filter } from '../../lib/metrics/filter';
import { educationLabels, experienceLabels, explorerHref, monthHref, skillRowHref, techRowHref, toggleHref } from '../../lib/metrics/explorer';

export type Metrics = Awaited<ReturnType<typeof overviewMetrics>>;

// The Overview's panels (docs/metrics.md M2–M10) in the redesign's form (docs/redesign-plan.md): a title with an ⓘ
// for the explanation and the metric's notes, the panel's own switch, the chart, and one source line.

const jobs = jobsLabel;
const signed = (value: number) => (value > 0 ? `+${number(value)}` : value < 0 ? `−${number(-value)}` : '±0');
const linkProps = { scroll: false, prefetch: false } as const;

/** The source line of a metric; below the small-number threshold it says that shares are left out (metrics §1.5). */
function source(result: MetricResult<unknown>, base = result.base, extra?: string) {
  const small = base > 0 && base < MIN_BASE_SHARE ? 'too few jobs for shares' : undefined;
  return <SourceLine source={result.source} base={base} extra={[extra, small].filter(Boolean).join(' · ') || undefined} />;
}

// M2 -------------------------------------------------------------------------------------------------

export function CantonPanel({ result, filter }: { result: Metrics['cantons']; filter: Filter }) {
  const { cantons, unknown } = result.data;
  const anySelected = filter.canton.length > 0;
  const listed = cantons.filter(canton => canton.count > 0 || filter.canton.includes(canton.code));
  const mapped = cantons.map(canton => ({ ...canton, href: toggleHref(filter, 'canton', canton.code), selected: filter.canton.includes(canton.code) }));
  return <Panel title="Where are the jobs?" radar="cantons" source={source(result, result.base, 'Map: BFS GEOSTAT')}
    info={['Postings per canton; darker means more jobs. Click a canton on the map or in the list to filter the page.', ...result.notes]}>
    <div className={s.mapLayout}>
      <CantonMap cantons={mapped} base={result.base} />
      <Bars caption="Jobs per canton" base={result.base} anySelected={anySelected} top={10} rows={[
        ...listed.map(canton => ({ key: canton.code, label: canton.label, count: canton.count, share: canton.share,
          href: toggleHref(filter, 'canton', canton.code), selected: filter.canton.includes(canton.code), title: `${canton.label} (${canton.code}): ${jobs(canton.count)}` })),
        ...(unknown || filter.canton.includes('unknown') ? [{ key: 'unknown', label: 'No location', count: unknown, share: result.base ? unknown / result.base : null,
          href: toggleHref(filter, 'canton', 'unknown'), selected: filter.canton.includes('unknown'), other: true }] : []),
      ]} />
    </div>
  </Panel>;
}

// M3 -------------------------------------------------------------------------------------------------

export function RolesPanel({ result, filter }: { result: Metrics['roles']; filter: Filter }) {
  const { level, family, rows } = result.data;
  const occupations = level === 'occupation';
  return <Panel title={occupations ? 'Which occupations?' : 'Which roles?'} radar="roles" source={source(result)}
    info={[occupations ? 'ESCO occupations within the selected role family.' : 'Role families. Click one to filter the page and see its occupations.', ...result.notes]}>
    {occupations && family && <div className="crumbs">
      <Link href={explorerHref(filter, next => { next.role = []; next.occ = []; })} {...linkProps}>All role families</Link><span>›</span><span>{family.label}</span>
    </div>}
    <Bars caption={occupations ? 'Occupations' : 'Role families'} base={result.base}
      anySelected={occupations ? filter.occ.length > 0 : filter.role.length > 0}
      rows={rows.map(row => ({
        key: row.id ?? 'unmapped', label: row.label, count: row.count, share: row.share,
        href: row.id ? toggleHref(filter, occupations ? 'occ' : 'role', row.id) : undefined,
        selected: row.id !== null && (occupations ? filter.occ : filter.role).includes(row.id),
        other: row.id === null || row.id === 'rf:other-it',
        title: `${row.label}: ${jobs(row.count)}; open to beginners ${percent(row.entryShare, row.entryBase)}`,
      }))} />
  </Panel>;
}

// M4 and M5 ------------------------------------------------------------------------------------------

/** M4 and M5 share one panel; the switch keeps the filter and only changes what the panel lists. */
export function SkillsPanel({ hard, soft, filter }: { hard: Metrics['hardSkills']; soft: Metrics['softSkills']; filter: Filter }) {
  const tools = <Segmented label="Skill type" options={(['hard', 'soft'] as const).map(kind => ({
    label: kind === 'hard' ? 'Skill areas' : 'Soft skills', current: filter.skillView === kind,
    href: explorerHref(filter, next => { next.skillView = kind; }),
  }))} />;
  if (filter.skillView === 'soft') return <Panel title="Which skills?" radar="skills" tools={tools} source={source(soft)}
    info={['Soft skills: the share of jobs that name each one. Click one to filter the page.', ...soft.notes]}>
    <Bars caption="Soft skills" base={soft.base} anySelected={filter.soft.length > 0}
      rows={soft.data.rows.map(row => ({ key: row.id, label: row.label, count: row.count, share: row.share,
        href: toggleHref(filter, 'soft', row.id), selected: filter.soft.includes(row.id) }))} />
  </Panel>;
  const { level, parent, rows } = hard.data;
  const ids = rows.map(row => row.id);
  const up = parent?.parentId && explorerHref(filter, next => {
    next.skill = next.skill.filter(id => id !== parent.id && !ids.includes(id));
    next.skill.push(parent.parentId!);
  });
  const what = level === 'category' ? 'Skill categories' : level === 'skill' ? 'Skills' : 'Tools';
  return <Panel title="Which skills?" radar="skills" tools={tools} source={source(hard)}
    info={[`${what}: the share of jobs that ask for each.${level === 'tool' ? '' : ' Click one to see what it contains.'}`, ...hard.notes]}>
    {parent && <div className="crumbs">
      <Link href={explorerHref(filter, next => { next.skill = []; })} {...linkProps}>All categories</Link><span>›</span><span>{parent.label}</span>
      {up && <Link href={up} {...linkProps}>One level up</Link>}
    </div>}
    <Bars caption={what} base={hard.base} anySelected={rows.some(row => filter.skill.includes(row.id))}
      rows={rows.map(row => ({
        key: row.id, label: row.label, count: row.count, share: row.share,
        href: skillRowHref(filter, row.id, parent?.id ?? null), selected: filter.skill.includes(row.id), other: row.id === OTHER_PROFESSIONAL,
        title: `${row.label}: ${jobs(row.count)}, ${number(row.required)} of them as a requirement`,
      }))} />
  </Panel>;
}

// Which technologies? (docs/insights-plan.md I3) ------------------------------------------------------------

export function TechnologiesPanel({ result, filter }: { result: Metrics['technologies']; filter: Filter }) {
  const { view, rows } = result.data;
  const languages = view === 'languages';
  const tools = <Segmented label="Technology type" options={[
    { label: 'Programming languages', current: languages, href: explorerHref(filter, next => { next.techView = 'languages'; }) },
    { label: 'Tools', current: !languages, href: explorerHref(filter, next => { next.techView = 'tools'; }) },
  ]} />;
  return <Panel title="Which technologies?" radar="technologies" tools={tools} source={source(result)}
    info={[languages
      ? 'Programming languages, and SQL as the language of databases: the share of jobs that ask for each. A tool counts for its language too (Django for Python).'
      : 'Tools and products, such as Power BI, Excel, Docker or SAP S/4HANA: the share of jobs that ask for each. Methods such as Scrum or ITIL are under “Which skills?”.',
    'Click one to filter the page; click it again to remove it.', ...result.notes]}>
    <Bars caption={languages ? 'Programming languages' : 'Tools'} base={result.base} anySelected={rows.some(row => filter.skill.includes(row.id))}
      rows={rows.map(row => ({
        key: row.id, label: row.label, count: row.count, share: row.share, tag: row.id === SQL ? 'query language' : undefined,
        href: techRowHref(filter, row.id, row.ancestors), selected: filter.skill.includes(row.id),
        title: `${row.label}: ${jobs(row.count)}, ${number(row.required)} of them as a requirement`,
      }))} />
  </Panel>;
}

// M6 -------------------------------------------------------------------------------------------------

export function LanguagesPanel({ result, filter }: { result: Metrics['languages']; filter: Filter }) {
  const { combinations, germanNotRequired, noneStated, germanLevels } = result.data;
  const germanJobs = germanLevels.reduce((sum, row) => sum + row.count, 0);
  const german = filter.languageView === 'german';
  const tools = <Segmented label="Language view" options={[
    { label: 'Combinations', current: !german, href: explorerHref(filter, next => { next.languageView = 'combinations'; }) },
    { label: 'German level', current: german, href: explorerHref(filter, next => { next.languageView = 'german'; }) },
  ]} />;
  const info = [
    german ? 'The minimum German level asked, among jobs that require German.' : 'Required languages per job, as a combination. Preferred languages are left out.',
    `${percent(germanNotRequired.share, germanNotRequired.base)} of the jobs that name a language do not require German (${number(germanNotRequired.count)} of ${number(germanNotRequired.base)}); ${jobs(noneStated)} name none.`,
    ...result.notes,
  ];
  return <Panel title="Which languages?" radar="languages" tools={tools} info={info}
    source={german ? source(result, germanJobs, 'jobs that require German') : source(result)}>
    {german
      ? <Bars caption="Minimum German level" base={germanJobs} rows={germanLevels.map(row => ({ key: row.level,
        label: row.level === 'unknown' ? 'Level not stated' : row.level.replace('-', '–'), count: row.count, share: row.share, other: row.level === 'unknown' }))} />
      : <Bars caption="Language combinations" base={result.base} anySelected={filter.langset.length > 0}
        rows={combinations.map(row => ({ key: row.key, label: row.label, count: row.count, share: row.share,
          href: row.key === 'other' ? undefined : toggleHref(filter, 'langset', row.key),
          selected: filter.langset.includes(row.key), other: row.key === 'other' || row.key === 'none' }))} />}
  </Panel>;
}

// M7 -------------------------------------------------------------------------------------------------

export function EmployersPanel({ result, filter }: { result: Metrics['employers']; filter: Filter }) {
  const all = filter.employersWithAgencies;
  return <Panel title="Who is hiring?" radar="employers" source={source(result)}
    info={[`${percent(result.data.agencyShare, result.base)} of these jobs come through recruitment agencies. "Direct employers" leaves those jobs out of the list.`, ...result.notes]}
    tools={<Segmented label="Employers" options={[
      { label: 'Direct employers', href: explorerHref(filter, next => { next.employersWithAgencies = false; }), current: !all },
      { label: 'With agencies', href: explorerHref(filter, next => { next.employersWithAgencies = true; }), current: all },
    ]} />}>
    <Bars caption="Employers" base={result.base} anySelected={filter.company.length > 0}
      rows={result.data.rows.map(row => ({ key: row.id, label: row.label, count: row.count, share: row.share, tag: row.isAgency ? 'agency' : undefined,
        href: toggleHref(filter, 'company', row.id), selected: filter.company.includes(row.id) }))} />
  </Panel>;
}

// M8 -------------------------------------------------------------------------------------------------

export function DemandPanel({ result, filter }: { result: Metrics['demand']; filter: Filter }) {
  const { months, earlier, change } = result.data;
  const max = Math.max(1, ...months.map(row => row.count));
  const lastComplete = months.length ? addMonths(months[months.length - 1].month, -1) : null;
  const peak = months.reduce((best, row) => (row.count > best.count ? row : best), months[0]);
  const selected = (month: string) => (filter.from !== null || filter.to !== null)
    && (!filter.from || month >= filter.from) && (!filter.to || month <= filter.to);
  const anySelected = months.some(row => selected(row.month));
  const notes = [
    'New postings per month, by the month they were created. Click a month to filter the page; click it again to clear. The hatched column is the month in progress.',
    ...(earlier > 0 && months.length > 0 ? [`Created before ${monthLabel(months[0].month)}: ${jobs(earlier)}, not shown as columns.`] : []),
    ...result.notes,
  ];
  return <Panel title="How is demand changing?" radar="demand" info={notes} source={source(result)}>
    {change && <div className={s.change}>
      <strong>{number(change.period.count)}</strong>
      <div><b>new postings in {periodLabel(change.period.from, change.period.to)}</b>
        <span>{signed(change.delta)}{change.pct !== null && <> ({change.pct > 0 ? '+' : ''}{Math.round(change.pct * 100)}%)</>} vs {periodLabel(change.previous.from, change.previous.to)} ({number(change.previous.count)})</span></div>
    </div>}
    <div className={s.columnsChart}>
      <div className={s.columns} role="list" aria-label="New postings per month">
        {months.map(row => {
          const label = row.partial || row.month === lastComplete || row.month === peak?.month || (anySelected && selected(row.month));
          return <Link key={row.month} role="listitem" href={monthHref(filter, row.month)} {...linkProps} className={s.column}
            data-muted={String(anySelected && !selected(row.month))} data-partial={String(row.partial)} data-labelled={String(Boolean(label))}
            title={`${monthLabel(row.month)}: ${jobs(row.count)}${row.partial ? ' (month in progress)' : ''}`}>
            <b>{number(row.count)}</b>
            <i style={{ height: `${(row.count / max) * 86}%` }} />
            <span className="sr-only">{monthLabel(row.month)}: {jobs(row.count)}{row.partial ? ', month in progress' : ''}</span>
          </Link>;
        })}
      </div>
      <div className={s.monthLabels} aria-hidden="true">
        {months.map((row, index) => <span key={row.month}>{shortMonth(row.month)}{(index === 0 || row.month.endsWith('-01')) && <small>{row.month.slice(0, 4)}</small>}</span>)}
      </div>
    </div>
  </Panel>;
}

// M9 -------------------------------------------------------------------------------------------------

function TrendList({ title, rows, href }: { title: string; rows: TrendRow[]; href: (id: string) => string }) {
  return <div><h3>{title}</h3>
    {rows.length ? <ul className={s.trendList}>{rows.map(row => <li key={row.id} data-radar-row={row.label}>
      <Link href={href(row.id)} {...linkProps} title={`${row.label}: ${Math.round(row.p0 * 100)}% → ${Math.round(row.p1 * 100)}% of jobs (z = ${row.z.toFixed(1)})`}>
        <span className={s.arrow} data-up={String(row.change > 0)} aria-hidden="true">{row.change > 0 ? '▲' : '▼'}</span>
        <span className={s.trendLabel}>{row.label}</span><b>{row.change > 0 ? '+' : '−'}{Math.abs(row.change * 100).toFixed(1)} pp</b>
      </Link></li>)}</ul> : <p className="empty">No clear change</p>}
  </div>;
}

export function TrendsPanel({ result, filter }: { result: Metrics['trends']; filter: Filter }) {
  const { periods, roles, skills, status } = result.data;
  const message = status === 'base-too-small' ? result.notes[0] : null;
  const compared = `${periodLabel(periods.p1.from, periods.p1.to)} vs ${periodLabel(periods.p0.from, periods.p0.to)}`;
  return <Panel id="trends" title="What is rising or falling?" radar="trends" source={source(result, result.base, compared)}
    info={['The change in the share of jobs between two periods, in percentage points. Listed only when the change is clear (|z| ≥ 1.96).',
      `${periodLabel(periods.p0.from, periods.p0.to)}: ${jobs(periods.n0)}. ${periodLabel(periods.p1.from, periods.p1.to)}: ${jobs(periods.n1)}.`,
      ...result.notes.filter(note => note !== message && note !== SNAPSHOT_CAVEAT), SNAPSHOT_CAVEAT]}
    tools={<Segmented label="Period length" options={[3, 6].map(months => ({
      label: `${months} months`, current: filter.trendMonths === months,
      href: explorerHref(filter, next => { next.trendMonths = months as 3 | 6; }),
    }))} />}>
    {message ? <p className="empty">{message}</p> : <div className={s.trendGrid}>
      <TrendList title="Roles rising" rows={roles.rising} href={id => toggleHref(filter, 'role', id)} />
      <TrendList title="Roles falling" rows={roles.falling} href={id => toggleHref(filter, 'role', id)} />
      <TrendList title="Skills rising" rows={skills.rising} href={id => skillRowHref(filter, id, null)} />
      <TrendList title="Skills falling" rows={skills.falling} href={id => skillRowHref(filter, id, null)} />
    </div>}
  </Panel>;
}

// M10 ------------------------------------------------------------------------------------------------

export function EntryBarrierPanel({ result, filter }: { result: Metrics['entryBarrier']; filter: Filter }) {
  const { experience, education } = result.data;
  const byEducation = filter.barrierView === 'education';
  return <Panel title="How open to beginners?" radar="entry" source={source(result)}
    info={[byEducation ? 'The lowest education each job accepts.' : 'The minimum experience each job asks for.', 'Each view adds up to all jobs.', ...result.notes]}
    tools={<Segmented label="Barrier" options={[
      { label: 'Experience', current: !byEducation, href: explorerHref(filter, next => { next.barrierView = 'experience'; }) },
      { label: 'Education', current: byEducation, href: explorerHref(filter, next => { next.barrierView = 'education'; }) },
    ]} />}>
    {byEducation
      ? <Bars caption="Lowest education accepted" base={result.base} anySelected={filter.edu.length > 0} scale={result.base}
        rows={education.map(row => ({ key: row.bucket, label: educationLabels[row.bucket], count: row.count, share: row.share,
          href: toggleHref(filter, 'edu', row.bucket), selected: filter.edu.includes(row.bucket), other: row.bucket === 'unknown' }))} />
      : <Bars caption="Minimum experience" base={result.base} anySelected={filter.exp.length > 0} scale={result.base}
        rows={experience.map(row => ({ key: row.bucket, label: experienceLabels[row.bucket], count: row.count, share: row.share,
          href: toggleHref(filter, 'exp', row.bucket), selected: filter.exp.includes(row.bucket), other: row.bucket === 'unknown' }))} />}
  </Panel>;
}
