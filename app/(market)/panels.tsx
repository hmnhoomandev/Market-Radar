import Link from 'next/link';
import s from './overview.module.css';
import { CantonMap } from './canton-map';
import { Bars } from '../components/bars';
import { Panel, Segmented } from '../components/panel';
import { jobsLabel, monthLabel, number, percent, periodLabel, shortMonth } from '../../lib/format';
import { MIN_BASE_SHARE, TREND_MONTHS } from '../../lib/metrics/constants';
import { addMonths, OTHER_PROFESSIONAL, type MetricResult, type TrendRow } from '../../lib/metrics';
import { SQL, type overviewMetrics } from '../../lib/metrics/insights';
import type { Filter } from '../../lib/metrics/filter';
import { educationLabels, experienceLabels, explorerHref, monthHref, skillRowHref, techRowHref, toggleHref } from '../../lib/metrics/explorer';

export type Metrics = Awaited<ReturnType<typeof overviewMetrics>>;

// The Overview's panels (docs/metrics.md M2–M10) in the redesign's form (docs/redesign-plan.md): a title with an ⓘ
// for the explanation and the metric's notes, the panel's own switch and the chart.

const jobs = jobsLabel;
const signed = (value: number) => (value > 0 ? `+${number(value)}` : value < 0 ? `−${number(-value)}` : '±0');
const linkProps = { scroll: false, prefetch: false } as const;

/** The page names its source once; a panel only says that shares are left out below the small-number threshold (metrics §1.5). */
const source = (result: MetricResult<unknown>, base = result.base) => (base > 0 && base < MIN_BASE_SHARE ? 'Too few jobs for shares' : undefined);

// M2 -------------------------------------------------------------------------------------------------

export function CantonPanel({ result, filter, total }: { result: Metrics['cantons']; filter: Filter; total: number }) {
  const { cantons, unknown } = result.data;
  const anySelected = filter.canton.length > 0;
  const listed = cantons.filter(canton => canton.count > 0 || filter.canton.includes(canton.code));
  const mapped = cantons.map(canton => ({ ...canton, href: toggleHref(filter, 'canton', canton.code), selected: filter.canton.includes(canton.code) }));
  return <Panel title="Where are the jobs?" radar="cantons" source={source(result)}
    info={['Darker means more jobs. Click a canton to filter.', ...result.notes]}>
    <div className={s.mapLayout}>
      <CantonMap cantons={mapped} base={result.base} />
      <Bars total={total} caption="Jobs per canton" base={result.base} anySelected={anySelected} top={10} rows={[
        ...listed.map(canton => ({ key: canton.code, label: canton.label, count: canton.count, share: canton.share,
          href: toggleHref(filter, 'canton', canton.code), selected: filter.canton.includes(canton.code), title: `${canton.label} (${canton.code}): ${jobs(canton.count)}` })),
        ...(unknown || filter.canton.includes('unknown') ? [{ key: 'unknown', label: 'No location', count: unknown, share: result.base ? unknown / result.base : null,
          href: toggleHref(filter, 'canton', 'unknown'), selected: filter.canton.includes('unknown'), other: true }] : []),
      ]} />
    </div>
  </Panel>;
}

// M3 -------------------------------------------------------------------------------------------------

export function RolesPanel({ result, filter, total }: { result: Metrics['roles']; filter: Filter; total: number }) {
  const { level, family, rows } = result.data;
  const occupations = level === 'occupation';
  return <Panel title={occupations ? 'Which occupations?' : 'Which roles?'} radar="roles" source={source(result)}
    info={[occupations ? 'Occupations in this role family (ESCO).' : 'Click a role to filter and see its occupations.', ...result.notes]}>
    {occupations && family && <div className="crumbs">
      <Link href={explorerHref(filter, next => { next.role = []; next.occ = []; })} {...linkProps}>All role families</Link><span>›</span><span>{family.label}</span>
    </div>}
    <Bars total={total} caption={occupations ? 'Occupations' : 'Role families'} base={result.base}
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
export function SkillsPanel({ hard, soft, filter, total }: { hard: Metrics['hardSkills']; soft: Metrics['softSkills']; filter: Filter; total: number }) {
  const tools = <Segmented label="Skill type" options={(['hard', 'soft'] as const).map(kind => ({
    label: kind === 'hard' ? 'Skill areas' : 'Soft skills', current: filter.skillView === kind,
    href: explorerHref(filter, next => { next.skillView = kind; }),
  }))} />;
  if (filter.skillView === 'soft') return <Panel title="Which skills?" radar="skills" tools={tools} source={source(soft)}
    info={['Share of jobs that name each one. Click to filter.', ...soft.notes]}>
    <Bars total={total} caption="Soft skills" base={soft.base} anySelected={filter.soft.length > 0}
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
    info={[`Share of jobs that ask for each.${level === 'tool' ? '' : ' Click one to open it.'}`, ...hard.notes]}>
    {parent && <div className="crumbs">
      <Link href={explorerHref(filter, next => { next.skill = []; })} {...linkProps}>All categories</Link><span>›</span><span>{parent.label}</span>
      {up && <Link href={up} {...linkProps}>One level up</Link>}
    </div>}
    <Bars total={total} caption={what} base={hard.base} anySelected={rows.some(row => filter.skill.includes(row.id))}
      rows={rows.map(row => ({
        key: row.id, label: row.label, count: row.count, share: row.share,
        href: skillRowHref(filter, row.id, parent?.id ?? null), selected: filter.skill.includes(row.id), other: row.id === OTHER_PROFESSIONAL,
        title: `${row.label}: ${jobs(row.count)}, ${number(row.required)} of them as a requirement`,
      }))} />
  </Panel>;
}

// Which technologies? (docs/insights-plan.md I3) ------------------------------------------------------------

export function TechnologiesPanel({ result, filter, total }: { result: Metrics['technologies']; filter: Filter; total: number }) {
  const { view, rows } = result.data;
  const languages = view === 'languages';
  const tools = <Segmented label="Technology type" options={[
    { label: 'Programming languages', current: languages, href: explorerHref(filter, next => { next.techView = 'languages'; }) },
    { label: 'Tools', current: !languages, href: explorerHref(filter, next => { next.techView = 'tools'; }) },
  ]} />;
  return <Panel title="Which technologies?" radar="technologies" tools={tools} source={source(result)}
    info={[languages ? 'Share of jobs that ask for each language. Click to filter.' : 'Share of jobs that ask for each tool. Click to filter.', ...result.notes]}>
    <Bars total={total} caption={languages ? 'Programming languages' : 'Tools'} base={result.base} anySelected={rows.some(row => filter.skill.includes(row.id))}
      rows={rows.map(row => ({
        key: row.id, label: row.label, count: row.count, share: row.share, tag: row.id === SQL ? 'query language' : undefined,
        href: techRowHref(filter, row.id, row.ancestors), selected: filter.skill.includes(row.id),
        title: `${row.label}: ${jobs(row.count)}, ${number(row.required)} of them as a requirement`,
      }))} />
  </Panel>;
}

// M6 -------------------------------------------------------------------------------------------------

export function LanguagesPanel({ result, filter, total }: { result: Metrics['languages']; filter: Filter; total: number }) {
  const { combinations, germanNotRequired, noneStated, germanLevels } = result.data;
  const germanJobs = germanLevels.reduce((sum, row) => sum + row.count, 0);
  const german = filter.languageView === 'german';
  const tools = <Segmented label="Language view" options={[
    { label: 'Combinations', current: !german, href: explorerHref(filter, next => { next.languageView = 'combinations'; }) },
    { label: 'German level', current: german, href: explorerHref(filter, next => { next.languageView = 'german'; }) },
  ]} />;
  const info = [
    german ? 'Lowest German level, among jobs that require German.' : 'Required languages of each job.',
    `${percent(germanNotRequired.share, germanNotRequired.base)} of jobs that name a language do not require German; ${jobs(noneStated)} name none.`,
    ...result.notes,
  ];
  return <Panel title="Which languages?" radar="languages" tools={tools} info={info}
    source={german ? source(result, germanJobs) : source(result)}>
    {german
      ? <Bars total={total} caption="Minimum German level" base={germanJobs} rows={germanLevels.map(row => ({ key: row.level,
        label: row.level === 'unknown' ? 'Level not stated' : row.level.replace('-', '–'), count: row.count, share: row.share, other: row.level === 'unknown' }))} />
      : <Bars total={total} caption="Language combinations" base={result.base} anySelected={filter.langset.length > 0}
        rows={combinations.map(row => ({ key: row.key, label: row.label, count: row.count, share: row.share,
          href: row.key === 'other' ? undefined : toggleHref(filter, 'langset', row.key),
          selected: filter.langset.includes(row.key), other: row.key === 'other' || row.key === 'none' }))} />}
  </Panel>;
}

// M7 -------------------------------------------------------------------------------------------------

export function EmployersPanel({ result, filter, total }: { result: Metrics['employers']; filter: Filter; total: number }) {
  const all = filter.employersWithAgencies;
  return <Panel title="Who is hiring?" radar="employers" source={source(result)}
    info={[`${percent(result.data.agencyShare, result.base)} of these jobs come through agencies.`]}
    tools={<Segmented label="Employers" options={[
      { label: 'Direct employers', href: explorerHref(filter, next => { next.employersWithAgencies = false; }), current: !all },
      { label: 'With agencies', href: explorerHref(filter, next => { next.employersWithAgencies = true; }), current: all },
    ]} />}>
    <Bars total={total} caption="Employers" base={result.base} anySelected={filter.company.length > 0}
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
    'New postings per month. Click a month to filter. Hatched: month in progress.',
    ...(earlier > 0 && months.length > 0 ? [`Older than ${monthLabel(months[0].month)}: ${jobs(earlier)}, not shown.`] : []),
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

/** Each row as "was → now" on one scale: a hollow dot before, a filled one now, green up and red down. */
function TrendList({ title, rows, max, href }: { title: string; rows: TrendRow[]; max: number; href: (id: string) => string }) {
  const at = (share: number) => `${(share / max) * 100}%`;
  return <div className={s.trendGroup}><h3>{title}</h3>
    {rows.length ? <ul className={s.trendList}>{rows.map(row => <li key={row.id} data-radar-row={row.label}>
      <Link href={href(row.id)} {...linkProps} data-up={String(row.change > 0)}
        title={`${row.label}: ${Math.round(row.p0 * 100)}% → ${Math.round(row.p1 * 100)}% of jobs`}>
        <span className={s.trendLabel}>{row.label}</span>
        <span className={s.dumbbell} aria-hidden="true">
          <i style={{ left: at(Math.min(row.p0, row.p1)), width: at(Math.abs(row.p1 - row.p0)) }} />
          <i data-was style={{ left: at(row.p0) }} /><i data-now style={{ left: at(row.p1) }} />
        </span>
        <span className={s.trendShares}>{Math.round(row.p0 * 100)}% → <b>{Math.round(row.p1 * 100)}%</b></span>
        <b className={s.trendChange}>{row.change > 0 ? '▲ +' : '▼ −'}{Math.abs(row.change * 100).toFixed(1)}</b>
      </Link></li>)}</ul> : <p className="empty">No clear change</p>}
  </div>;
}

export function TrendsPanel({ result, filter }: { result: Metrics['trends']; filter: Filter }) {
  const { periods, roles, skills, status } = result.data;
  // One scale for roles and skills, so that lengths can be compared.
  const max = Math.max(0.05, ...[roles, skills].flatMap(group => [...group.rising, ...group.falling]).flatMap(row => [row.p0, row.p1])) * 1.06;
  const message = status === 'base-too-small' ? result.notes[0] : null;
  return <Panel id="trends" title="What is rising or falling?" radar="trends" source={source(result)}
    info={[`Change in share of jobs: ${periodLabel(periods.p0.from, periods.p0.to)} → ${periodLabel(periods.p1.from, periods.p1.to)}. Only clear changes are listed.`,
      ...result.notes.filter(note => note !== message)]}
    tools={<Segmented label="Period length" options={TREND_MONTHS.map(months => ({
      label: months === 1 ? '1 month' : `${months} months`, current: filter.trendMonths === months,
      href: explorerHref(filter, next => { next.trendMonths = months; }),
    }))} />}>
    <p className={s.trendPeriods}><span data-was />{periodLabel(periods.p0.from, periods.p0.to)}<span data-now />{periodLabel(periods.p1.from, periods.p1.to)}<small>share of jobs</small></p>
    {message ? <p className="empty">{message}</p> : <>
      <TrendList max={max} title="Roles" rows={[...roles.rising, ...roles.falling]} href={id => toggleHref(filter, 'role', id)} />
      <TrendList max={max} title="Skills" rows={[...skills.rising, ...skills.falling]} href={id => skillRowHref(filter, id, null)} />
    </>}
  </Panel>;
}

// M10 ------------------------------------------------------------------------------------------------

export function EntryBarrierPanel({ result, filter, total }: { result: Metrics['entryBarrier']; filter: Filter; total: number }) {
  const { experience, education } = result.data;
  const byEducation = filter.barrierView === 'education';
  return <Panel title="How open to beginners?" radar="entry" source={source(result)}
    info={[byEducation ? 'Lowest education each job accepts.' : 'Minimum experience each job asks for.', ...result.notes]}
    tools={<Segmented label="Barrier" options={[
      { label: 'Experience', current: !byEducation, href: explorerHref(filter, next => { next.barrierView = 'experience'; }) },
      { label: 'Education', current: byEducation, href: explorerHref(filter, next => { next.barrierView = 'education'; }) },
    ]} />}>
    {byEducation
      ? <Bars total={total} caption="Lowest education accepted" base={result.base} anySelected={filter.edu.length > 0} scale={result.base}
        rows={education.map(row => ({ key: row.bucket, label: educationLabels[row.bucket], count: row.count, share: row.share,
          href: toggleHref(filter, 'edu', row.bucket), selected: filter.edu.includes(row.bucket), other: row.bucket === 'unknown' }))} />
      : <Bars total={total} caption="Minimum experience" base={result.base} anySelected={filter.exp.length > 0} scale={result.base}
        rows={experience.map(row => ({ key: row.bucket, label: experienceLabels[row.bucket], count: row.count, share: row.share,
          href: toggleHref(filter, 'exp', row.bucket), selected: filter.exp.includes(row.bucket), other: row.bucket === 'unknown' }))} />}
  </Panel>;
}
