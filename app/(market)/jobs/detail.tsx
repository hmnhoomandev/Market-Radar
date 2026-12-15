// One posting with the origin of every value (docs/restructure-plan.md, /jobs/[id]): shown beside the job list
// and on the posting's own page. Below the values comes the posting text, with the quotes that back each value
// marked (docs/insights-plan.md I9).
// Each value carries one small origin label; its quote shows on hover, or for every value with "Show quotes"
// (docs/redesign-plan.md step 5).

import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import s from './jobs.module.css';
import { Info } from '../../components/info';
import { Icon } from '../../components/icons';
import { url } from '../../../lib/query';
import { JOBS_PATH, type FieldRow, type JobDetail, type JobField, type Origin } from '../../../lib/metrics/jobs';
import { dayLabel } from '../../../lib/format';
import { highlight, type Quote } from '../../../lib/metrics/highlight';
import { levelLabels } from '../../../lib/metrics/explorer';
import { HEADCOUNT_ATTRIBUTION, HEADCOUNT_SOURCE } from '../../../lib/sources/headcountlabs/adapter';

const fieldLabels: Record<JobField, string> = {
  is_it: 'IT job', role_family: 'Role family', occupation: 'Occupation (ESCO)', entry_level: 'Open to beginners',
  experience_min_years: 'Minimum experience', education_level: 'Minimum education', remote: 'Remote work', posting_language: 'Posting language',
};
const originLabels: Record<Origin, { label: string; title: string }> = {
  source: { label: 'Source', title: 'From the data the source gives with the posting.' },
  ai: { label: 'AI', title: 'Read from the posting text by the AI; its quote was checked against the text.' },
  manual: { label: 'Staff', title: 'Set by staff after checking the posting.' },
  rule: { label: 'Rule', title: 'Set by a fixed rule from the other values.' },
  inferred: { label: 'Implied', title: 'Implied by a more specific skill.' },
  none: { label: '', title: '' },
};
const agencyReasons: Record<string, { origin: Origin; title: string }> = {
  source_flag: { origin: 'source', title: 'The source marks the employer as a recruitment agency.' },
  agency_list: { origin: 'rule', title: 'The employer is on the list of recruitment agencies.' },
  phrase: { origin: 'rule', title: 'The posting text says it is posted on behalf of a client.' },
};
const excludedNotes = {
  not_it: 'Not counted: not an IT job.',
  duplicate: 'Not counted: repeats another posting.',
  deleted: 'Not counted: removed at the source.',
} as const;
const flagNotes: Record<string, string> = {
  stale: 'Over a year old; may no longer be open.',
  multi_region: 'Posted for several regions.',
  no_location: 'No place of work named.',
  language_unknown: 'Posting language unknown.',
};

/** What the source said, when the value used differs from it. */
function sourceNote(row: FieldRow) {
  if (!row.source) return null;
  return row.status === 'refined' ? `The source says “${row.source}”; the AI’s more specific reading is used.`
    : row.status === 'conflict' ? `The source says “${row.source}”; the AI’s reading is used (it reads the whole text).`
      : `The source says “${row.source}”.`;
}

/** The small label that says where a value comes from; hovering or focusing it shows the quote and the details. */
function OriginLabel({ origin, agree, quote, note, title }: { origin: Origin; agree?: boolean; quote?: string | null; note?: string | null; title?: string }) {
  if (origin === 'none') return null;
  const label = agree ? 'Source + AI' : originLabels[origin].label;
  const about = title ?? (agree ? 'The source and the AI give the same value.' : originLabels[origin].title);
  return <span className={s.origin} data-origin={agree ? 'agree' : origin} data-differs={String(Boolean(note))} tabIndex={0}
    aria-label={`${label}. ${quote ? `“${quote}”. ` : ''}${about}${note ? ` ${note}` : ''}`}>
    {label}
    <span className={s.originTip} role="tooltip" aria-hidden="true">
      {quote && <q>{quote}</q>}
      <span>{about}</span>
      {note && <span className={s.differs}>{note}</span>}
    </span>
  </span>;
}

/** The quote and the source's differing value, written out under the value once "Show quotes" is on. */
function Unfolded({ quote, note }: { quote?: string | null; note?: string | null }) {
  if (!quote && !note) return null;
  return <span className={s.unfolded} aria-hidden="true">
    {quote && <q className={s.quote}>{quote}</q>}
    {note && <span className={s.note}>{note}</span>}
  </span>;
}

/** One value of the grid. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function Field({ row }: { row: FieldRow }) {
  const note = sourceNote(row);
  return <Fact label={fieldLabels[row.field]}>
    <b>{row.value}</b>
    <OriginLabel origin={row.origin} agree={row.status === 'agree' && (row.origin === 'source' || row.origin === 'ai')} quote={row.quote} note={note} />
    <Unfolded quote={row.quote} note={note} />
  </Fact>;
}

/** A skill or language as a chip; required ones carry a dot, and the quote shows on hover. */
function Chip({ label, required, quote, detail }: { label: string; required: boolean; quote: string | null; detail: string }) {
  return <li className={s.chip} data-required={String(required)} tabIndex={quote ? 0 : undefined}
    aria-label={`${label}${required ? ', required' : ''}${quote ? `: “${quote}”` : ''}`}>
    {required && <i aria-hidden="true" />}{label}
    <span className={s.chipTip} role="tooltip" aria-hidden="true">
      {quote && <q>{quote}</q>}
      <span>{detail}</span>
    </span>
  </li>;
}

/** The posting; `listHref` is the list it was opened from, for the way back on small screens. */
export function JobDetailView({ job, staff, demo, listHref, pageHref, total }: {
  job: JobDetail; staff: boolean; demo: boolean; listHref?: string; pageHref?: string; total?: number;
}) {
  const fields = new Map(job.fields.map(row => [row.field, row]));
  const shown = (field: JobField) => fields.get(field)!;
  const agency = job.agencyReason ? agencyReasons[job.agencyReason] : null;
  const remote = shown('remote');
  const facts: ReactNode[] = [];
  // Only what is stated: a column of "Not stated" says nothing.
  for (const field of ['is_it', 'role_family', 'occupation', 'entry_level', 'experience_min_years', 'education_level'] as const) {
    if ((field !== 'is_it' || job.excluded === 'not_it') && shown(field).value !== null) facts.push(<Field key={field} row={shown(field)} />);
  }
  return <article className={s.detail} aria-label="Posting">
    {listHref && <Link className={s.back} href={listHref} scroll={false} prefetch={false}>← Back to {total === undefined ? 'the list' : `all ${total} jobs`}</Link>}
    <header className={s.detailHead}>
      <h2>{job.title}</h2>
      <div className={s.detailTools}>
        <label className={s.quoteSwitch}><input type="checkbox" /><span aria-hidden="true" />Show sources</label>
        {pageHref && <Link className="button quiet" href={pageHref} prefetch={false} title="Open as a page"><Icon name="link" size={15} />Page</Link>}
      </div>
    </header>
    <p className={s.who}>
      <Link href={url(JOBS_PATH, { company: job.company.id })} prefetch={false}>{job.company.name}</Link>
      {job.cantons.length > 0 && <> · {job.cantons.map(canton => canton.label).join(', ')}</>}
      {' '}· {job.firstSeenDate ? 'first seen' : 'posted'} {dayLabel(job.created)}
      {staff && job.url && <> · <a href={job.url} target="_blank" rel="noopener noreferrer">Open original ↗</a></>}
    </p>
    {job.excluded && <p className={`notice ${s.excluded}`} role="note">{excludedNotes[job.excluded]}</p>}
    {job.flags.some(flag => flagNotes[flag]) && <ul className={s.flags}>
      {job.flags.filter(flag => flagNotes[flag]).map(flag => <li key={flag} data-flag={flag}>{flagNotes[flag]}</li>)}
    </ul>}
    <dl className={s.facts}>
      {facts}
      {job.level && <Fact label="Level"><b>{levelLabels[job.level]}</b></Fact>}
      {job.workload && <Fact label="Workload"><b>{job.workload}</b></Fact>}
      {remote.value && <Fact label="Remote work"><b>{remote.value}</b><OriginLabel origin={remote.origin} quote={remote.quote} /><Unfolded quote={remote.quote} /></Fact>}
      <Fact label="Employer"><b>{job.viaAgency ? 'Recruitment agency' : 'Direct employer'}</b>
        {agency && <OriginLabel origin={agency.origin} title={agency.title} />}</Fact>
      {shown('posting_language').value !== null && <Field row={shown('posting_language')} />}
    </dl>
    <p className={s.how}>{demo ? 'Invented demo posting. ' : ''}Read by AI and from the source. “Show sources” tells which.</p>

    <h3>Hard skills{job.implied.length > 0 && <Info label="Broader skills">Also counted as: {job.implied.map(skill => skill.label).join(', ')}.</Info>}</h3>
    {job.hardSkills.length ? <ul className={s.chips}>
      {job.hardSkills.map(skill => <Chip key={skill.id} label={skill.label} required={skill.requirement === 'required'} quote={skill.quote}
        detail={`${requirementText(skill.requirement)} · from ${skill.origins.map(origin => originLabels[origin].label).join(' + ')}`} />)}
    </ul> : <p className={s.unknown}>None named.</p>}

    <h3>Soft skills</h3>
    {job.softSkills.length ? <ul className={s.chips}>
      {job.softSkills.map(skill => <Chip key={skill.id} label={skill.label} required={false} quote={skill.quote} detail="Soft skill named in the posting" />)}
    </ul> : <p className={s.unknown}>None named.</p>}

    <h3>Languages</h3>
    {job.languages.length ? <ul className={s.chips}>
      {job.languages.map(language => <Chip key={language.code} required={language.requirement === 'required'} quote={language.quote}
        label={[language.label, language.level].filter(Boolean).join(' · ')}
        detail={`${requirementText(language.requirement)} · from ${originLabels[language.origin].label}`} />)}
    </ul> : <p className={s.unknown}>None named.</p>}

    <PostingText job={job} demo={demo} />
    {job.source === HEADCOUNT_SOURCE && <p className={s.implied}>{HEADCOUNT_ATTRIBUTION}</p>}
  </article>;
}

/** The posting text, with the words behind each value marked; hovering a mark names the values it backs. */
function PostingText({ job, demo }: { job: JobDetail; demo: boolean }) {
  if (!job.text) return null;
  const quotes: Quote[] = [
    ...job.fields.flatMap(row => (row.quote && row.value ? [{ quote: row.quote, label: `${fieldLabels[row.field]}: ${row.value}` }] : [])),
    ...[...job.hardSkills, ...job.softSkills].flatMap(item => (item.quote ? [{ quote: item.quote, label: item.label }] : [])),
    ...job.languages.flatMap(item => (item.quote ? [{ quote: item.quote, label: [item.label, item.level].filter(Boolean).join(' ') }] : [])),
  ];
  const segments = highlight(job.text, quotes);
  return <section className={s.text} id="posting-text" aria-label="Posting text">
    <h3>Posting text
      <Info label="About the posting text">
        <p>Marked words back the values above; hover one. Names and contacts are removed.{demo ? ' The demo text is invented.' : ''}</p>
      </Info>
    </h3>
    <div className={s.textBody}>
      {segments.map((segment, index) => segment.labels.length
        ? <mark key={index} title={segment.labels.join(' · ')}>{segment.text}</mark>
        : <Fragment key={index}>{segment.text}</Fragment>)}
    </div>
  </section>;
}

const requirementText = (requirement: string) => (requirement === 'required' ? 'Required' : requirement === 'preferred' ? 'Preferred' : 'Requirement not stated');
