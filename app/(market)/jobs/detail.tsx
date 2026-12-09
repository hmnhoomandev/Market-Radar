// One posting with the origin of every value (docs/restructure-plan.md, /jobs/[id]): shown beside the job list
// and on the posting's own page. The posting text itself is never shown, only the quotes that back each value.

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './jobs.module.css';
import { url } from '../../../lib/query';
import { JOBS_PATH, type FieldRow, type JobDetail, type JobField, type Origin } from '../../../lib/metrics/jobs';
import { dayLabel } from '../../../lib/format';

const fieldLabels: Record<JobField, string> = {
  is_it: 'IT job', role_family: 'Role family', occupation: 'Occupation (ESCO)', entry_level: 'Open to beginners',
  experience_min_years: 'Minimum experience', education_level: 'Minimum education', remote: 'Remote work', posting_language: 'Posting language',
};
const originLabels: Record<Origin, { label: string; title: string }> = {
  x28: { label: 'x28', title: 'From the x28 tags of the posting' },
  ai: { label: 'AI', title: 'Read from the posting text by the AI; its quote was checked against the text' },
  manual: { label: 'Staff', title: 'Set by staff after checking the posting' },
  rule: { label: 'Rule', title: 'Set by a fixed rule from the other values' },
  inferred: { label: 'Implied', title: 'Implied by a more specific skill' },
  none: { label: '', title: '' },
};
const agencyReasons: Record<string, { origin: Origin; title: string }> = {
  x28_flag: { origin: 'x28', title: 'x28 marks the employer as a recruitment agency' },
  agency_list: { origin: 'rule', title: 'The employer is on the list of recruitment agencies' },
  phrase: { origin: 'rule', title: 'The posting text says it is posted on behalf of a client' },
};
const excludedNotes = {
  not_it: 'Not counted in the figures: this posting is not an IT job.',
  duplicate: 'Not counted in the figures: it repeats another posting.',
  deleted: 'Not counted in the figures: removed at the source.',
} as const;
const flagNotes: Record<string, string> = {
  stale: 'Created more than a year before the data was collected; it may no longer be open.',
  multi_region: 'Posted for several regions at once.',
  no_location: 'The posting names no place of work.',
  language_unknown: 'The language of the posting could not be told.',
};

function Badge({ origin, agree }: { origin: Origin; agree?: boolean }) {
  if (origin === 'none') return null;
  if (agree) return <span className={s.src} data-origin="agree" title="x28 and the AI give the same value">x28 + AI agree</span>;
  return <span className={s.src} data-origin={origin} title={originLabels[origin].title}>{originLabels[origin].label}</span>;
}

function Field({ row }: { row: FieldRow }) {
  return <>
    <dt>{fieldLabels[row.field]}</dt>
    <dd>
      {row.value === null ? <span className={s.unknown}>Not stated</span> : <b>{row.value}</b>}
      <Badge origin={row.origin} agree={row.status === 'agree' && (row.origin === 'x28' || row.origin === 'ai')} />
      {row.quote && <q className={s.quote}>{row.quote}</q>}
      {row.x28 && <span className={s.note}>{row.status === 'refined' ? `x28 says “${row.x28}”; the AI’s more specific reading is used.`
        : row.status === 'conflict' ? `x28 says “${row.x28}”; the AI’s reading is used (it reads the whole text).`
          : `x28 says “${row.x28}”.`}</span>}
    </dd>
  </>;
}

/** The posting; `listHref` is the list it was opened from, for the way back on small screens. */
export function JobDetailView({ job, staff, demo, listHref, pageHref, total }: {
  job: JobDetail; staff: boolean; demo: boolean; listHref?: string; pageHref?: string; total?: number;
}) {
  const fields = new Map(job.fields.map(row => [row.field, row]));
  const shown = (field: JobField) => fields.get(field)!;
  const agency = job.agencyReason ? agencyReasons[job.agencyReason] : null;
  const facts: ReactNode[] = [];
  if (job.excluded === 'not_it') facts.push(<Field key="is_it" row={shown('is_it')} />);
  for (const field of ['role_family', 'occupation', 'entry_level', 'experience_min_years', 'education_level'] as const) facts.push(<Field key={field} row={shown(field)} />);
  return <article className={s.detail} aria-label="Posting">
    {listHref && <Link className={s.back} href={listHref} scroll={false} prefetch={false}>← Back to {total === undefined ? 'the list' : `all ${total} jobs`}</Link>}
    <div className={s.detailHead}>
      <h2>{job.title}</h2>
      {pageHref && <Link href={pageHref} prefetch={false}>Open as a page</Link>}
    </div>
    <p className={s.who}>
      <Link href={url(JOBS_PATH, { company: job.company.id })} prefetch={false}>{job.company.name}</Link>
      {job.cantons.length > 0 && <> · {job.cantons.map(canton => canton.label).join(', ')}</>}
      {' '}· posted {dayLabel(job.created)}
      {staff && job.url && <> · <a href={job.url} target="_blank" rel="noopener noreferrer">Open original ↗</a></>}
    </p>
    {job.excluded && <p className={`notice ${s.excluded}`} role="note">{excludedNotes[job.excluded]}</p>}
    <dl className={s.facts}>
      {facts}
      <dt>Workload · remote</dt>
      <dd>{job.workload ?? <span className={s.unknown}>Workload not stated</span>} · {shown('remote').value
        ? <>{shown('remote').value}<Badge origin={shown('remote').origin} /></> : <span className={s.unknown}>remote not stated</span>}
        {shown('remote').quote && <q className={s.quote}>{shown('remote').quote}</q>}</dd>
      <dt>Employer</dt>
      <dd>{job.viaAgency ? 'Recruitment agency' : 'Direct employer'}
        {agency && <span className={s.src} data-origin={agency.origin} title={agency.title}>{originLabels[agency.origin].label}</span>}</dd>
      <Field row={shown('posting_language')} />
    </dl>
    {job.flags.filter(flag => flagNotes[flag]).map(flag => <p key={flag} className={s.note}>{flagNotes[flag]}</p>)}

    <h3>Hard skills</h3>
    {job.hardSkills.length ? <ul className={s.skills}>
      {job.hardSkills.map(skill => <li key={skill.id} className={s.skill} data-required={String(skill.requirement === 'required')}
        title={[skill.quote && `“${skill.quote}”`, `${requirementText(skill.requirement)} · from ${skill.origins.map(origin => originLabels[origin].label).join(' + ')}`].filter(Boolean).join('\n')}>
        {skill.label}</li>)}
    </ul> : <p className={s.unknown}>None named.</p>}
    {job.implied.length > 0 && <p className={s.implied}>Also counted under: {job.implied.map(skill => skill.label).join(', ')} (implied by the skills above).</p>}

    <h3>Soft skills</h3>
    {job.softSkills.length ? <ul className={s.skills}>
      {job.softSkills.map(skill => <li key={skill.id} className={s.skill} title={skill.quote ? `“${skill.quote}”` : undefined}>{skill.label}</li>)}
    </ul> : <p className={s.unknown}>None named.</p>}

    <h3>Languages</h3>
    {job.languages.length ? <ul className={s.skills}>
      {job.languages.map(language => <li key={language.code} className={s.skill} data-required={String(language.requirement === 'required')}
        title={[language.quote && `“${language.quote}”`, `from ${originLabels[language.origin].label}`].join('\n')}>
        {[language.label, language.level, language.requirement === 'unknown' ? null : language.requirement].filter(Boolean).join(' · ')}</li>)}
    </ul> : <p className={s.unknown}>None named.</p>}

    <p className={s.foot}>Shaded = required. Hover a skill or language for the words in the posting that name it.
      {demo ? ' Demo posting: invented, like its quotes.' : ' The AI’s quotes are checked against the posting text; values without a quote come from x28 or a rule.'}</p>
  </article>;
}

const requirementText = (requirement: string) => (requirement === 'required' ? 'Required' : requirement === 'preferred' ? 'Preferred' : 'Requirement not stated');
