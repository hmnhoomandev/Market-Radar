// What one posting of a check shows (docs/guided-data-plan.md §5), and the result of a finished check.

import Link from 'next/link';
import s from './quality.module.css';
import { number } from '../../../lib/format';
import type { Connection } from '../../../lib/data/db';
import { highlight, reviewPosting, reviewVersion, valueFields, type ValueField } from '../../../lib/pipeline/review';
import { checkScore } from '../../../lib/pipeline/spot-check';
import { CheckForm, type CheckField, type CheckProps } from './check-form';

export const fieldLabels: Record<ValueField, string> = {
  is_it: 'IT job', role_family: 'Role family', entry_level: 'Open to beginners', experience_min_years: 'Minimum years of experience',
  education_level: 'Minimum education', remote: 'Remote work',
};

const years = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15];
const notStated = 'not stated';

export async function CheckPosting({ db, mode, ids, at }: { db: Connection; mode: CheckProps['mode']; ids: string[]; at: number }) {
  const posting = ids[at] ? await reviewPosting(db, ids[at]) : null;
  if (!posting) return <p className="notice" role="alert">That posting is gone. <Link href="/quality?tab=quality">Back to Quality</Link></p>;
  const families = (await db.query<{ id: string; label_en: string }>('SELECT id, label_en FROM radar_role_family_catalog ORDER BY sort, id')).rows;
  const education = (await db.query<{ id: string; label_en: string }>('SELECT id, label_en FROM radar_education_levels ORDER BY rank')).rows;
  const yesNo: [string, string][] = [['true', 'Yes'], ['false', 'No']];
  const options: Record<ValueField, [string, string][]> = {
    is_it: yesNo,
    role_family: families.map(family => [family.id, family.label_en]),
    entry_level: [...yesNo, ['null', notStated]],
    experience_min_years: [['-', notStated], ...years.map(value => [String(value), String(value)] as [string, string])],
    education_level: [['null', notStated], ...education.map(level => [level.id, level.label_en] as [string, string])],
    remote: [['null', notStated], ['onsite', 'On site, no home office'], ['hybrid', 'Hybrid'], ['remote', 'Fully remote']],
  };
  const fields = valueFields.map((name): CheckField => {
    const { ai, evidence } = posting.fields[name];
    const encoded = ai === null || ai === undefined ? (name === 'experience_min_years' ? '-' : 'null') : String(ai);
    // A value the list does not have, such as a number of years in between, is added to it.
    const list = options[name].some(([value]) => value === encoded) || encoded === 'null' ? options[name] : [...options[name], [encoded, encoded] as [string, string]];
    return { name, label: fieldLabels[name], ai: encoded, aiLabel: list.find(([value]) => value === encoded)?.[1] ?? notStated, options: list, evidence };
  });
  const items = (['skills', 'soft_skills', 'languages'] as const).flatMap(list => posting.lists[list].filter(item => item.ai).map(item => ({
    key: `${list}:${item.id}`, label: item.label,
    kind: list === 'languages' ? `language${item.ai!.min_level ? `, ${item.ai!.min_level}` : ''}` : list === 'soft_skills' ? 'soft skill' : 'skill',
    evidence: item.ai!.evidence,
  })));
  const segments = highlight(posting.text, Object.values(posting.fields).map(field => ({ quote: field.evidence, source: 'ai' as const })))
    .map(segment => ({ text: segment.text, marked: segment.ai }));
  return <>
    <h2 className={s.checkTitle}>{posting.title} <small>{posting.company}{posting.url && <> · <a className="text-link" href={posting.url} target="_blank" rel="noreferrer">open the posting</a></>}</small></h2>
    <CheckForm key={posting.id} mode={mode} ids={ids} at={at} job={posting.id} version={reviewVersion(posting)} segments={segments} fields={fields} items={items} />
  </>;
}

export async function CheckResult({ db, ids, reviewer }: { db: Connection; ids: string[]; reviewer: string }) {
  const score = await checkScore(db, { ids, reviewer });
  return <section className={`panel ${s.done}`} role="status">
    <p className={s.score}>{number(score.right)} of {number(score.values)}</p>
    <h2>values were right on {number(score.postings)} {score.postings === 1 ? 'posting' : 'postings'}</h2>
    <p>{score.right === score.values ? 'Nothing to correct.' : 'Your corrections now show on the market pages.'}
      {score.weakest && ` Weakest: ${fieldLabels[score.weakest.field].toLowerCase()} (${score.weakest.right} of ${score.weakest.values}).`}</p>
    <div className="actions"><Link className={`button ${s['big-button']}`} href="/quality?tab=quality">Back to Quality</Link></div>
  </section>;
}
