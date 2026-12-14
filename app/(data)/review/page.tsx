import Link from 'next/link';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { staffSession } from '../../../lib/auth/session';
import { database, databaseEnabled } from '../../../lib/data/db';
import { one, type Query } from '../../../lib/query';
import { highlight, reviewPosting, reviewSample, reviewVersion, SAMPLE_SIZE, sourceValueFields, type ListField, type ListItem, type ReviewPosting, type ValueField } from '../../../lib/pipeline/review';
import { saveSpotCheck } from './actions';
import styles from './review.module.css';

type Option = { id: string; label_en: string };

export default async function Review({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const session = await staffSession();
  const jobId = one(query, 'job');
  const error = one(query, 'error');
  const data = session && databaseEnabled() ? await database().then(async db => ({
    sample: await reviewSample(db, session.id),
    posting: jobId ? await reviewPosting(db, jobId, session.id) : null,
    families: (await db.query<Option>('SELECT id, label_en FROM radar_role_family_catalog ORDER BY sort, id')).rows,
    education: (await db.query<Option>('SELECT id, label_en FROM radar_education_levels ORDER BY rank')).rows,
  })) : null;
  const done = data?.sample.entries.filter(entry => entry.reviewed).length ?? 0;

  return <><PageHead title="Spot check" info={<>Check what the AI and the source say about {SAMPLE_SIZE} postings against the text (about 30–40 minutes).
    The result is the accuracy per field on the Data Sources and Quality page.</>}><Link className="button quiet" href="/quality?tab=quality">Data quality</Link></PageHead>
    {error && <p className="notice" role="alert">{error}</p>}
    {one(query, 'saved') && <p className="notice" role="status" data-tone="ok">Saved. {data?.sample.entries.length ? `${done} of ${data.sample.entries.length} postings checked.` : ''}</p>}
    {one(query, 'done') && <p className="notice" role="status" data-tone="ok">All postings in the sample are checked. Run <code>npm run evaluate</code> or open Data Sources and Quality for the accuracy.</p>}
    {!session && <Panel title="Staff access"><p className="empty">This page is for signed-in staff.</p>
      <p className="button-row"><Link className="button" href="/signin">Sign in</Link></p></Panel>}
    {session && !data && <Panel title="Storage unavailable"><p className="empty">Configure PostgreSQL or enable the local development database.</p></Panel>}
    {data && !data.sample.model && <Panel title="Nothing to check yet"><p className="empty">No AI answers are applied. Run <code>npm run pipeline -- enrich</code> first.</p></Panel>}
    {data && data.posting && <PostingForm posting={data.posting} families={data.families} education={data.education} canSave={session?.role === 'editor'} />}
    {data && jobId && !data.posting && <p className="notice" role="alert">Unknown posting {jobId}.</p>}
    {data && data.sample.model && <section className="panel"><h2>Sample ({done} of {data.sample.entries.length} checked by you)</h2>
      <p>Stratified: postings where the source and the AI disagree, non-German postings, the junior and the general part of the x28 sample.
        Postings someone has checked stay in the sample. AI answers: {data.sample.model}.</p>
      <div className="table-scroll"><table><thead><tr><th>#</th><th>Posting</th><th>Company</th><th>Language</th><th>Why in the sample</th><th>Checked</th></tr></thead><tbody>
        {data.sample.entries.map((entry, index) => <tr key={entry.job_id}><td>{index + 1}</td>
          <td><Link className={styles.title} href={`/review?job=${encodeURIComponent(entry.job_id)}`}>{entry.title}</Link></td><td>{entry.company}</td>
          <td>{entry.posting_language ?? '—'}</td><td>{entry.stratum}</td><td>{entry.reviewed ? <span className={styles.done}>✓</span> : ''}</td></tr>)}
      </tbody></table></div>
    </section>}
  </>;
}

const fieldLabels: Record<ValueField, string> = {
  is_it: 'IT job', role_family: 'Role family', entry_level: 'Open to entry level', experience_min_years: 'Minimum years of experience',
  education_level: 'Minimum education', remote: 'Remote work',
};
const listLabels: Record<ListField, string> = { skills: 'Technical skills and tools', soft_skills: 'Soft skills', languages: 'Spoken languages' };

function PostingForm({ posting, families, education, canSave }: { posting: ReviewPosting; families: Option[]; education: Option[]; canSave: boolean }) {
  const label = (field: ValueField, value: unknown) => {
    if (value === null || value === undefined) return '—';
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    if (field === 'role_family') return families.find(family => family.id === value)?.label_en ?? String(value);
    if (field === 'education_level') return education.find(level => level.id === value)?.label_en ?? String(value);
    return String(value);
  };
  const quotes = [
    ...Object.values(posting.fields).map(field => ({ quote: field.evidence, source: 'ai' as const })),
    ...Object.values(posting.lists).flat().flatMap(item => [
      ...(item.ai ? [{ quote: item.ai.evidence, source: 'ai' as const }] : []),
      ...(item.source ? [{ quote: item.source.evidence, source: 'source' as const }] : []),
    ]),
  ];
  const previous = posting.previous;
  const had = (field: ValueField, value: unknown) => previous !== null && field in previous.values && JSON.stringify(previous.values[field] ?? null) === JSON.stringify(value);
  const radios = (field: ValueField, options: [string, unknown, string][]) => <div className={styles.choice}>
    {options.map(([value, parsed, text]) => <label key={value}><input type="radio" name={field} value={value} required defaultChecked={had(field, parsed)} /> {text}</label>)}
  </div>;
  const select = (field: ValueField, options: [string, unknown, string][]) => {
    const chosen = options.find(([, parsed]) => had(field, parsed));
    return <select name={field} required defaultValue={chosen?.[0] ?? ''} aria-label={fieldLabels[field]}>
      <option value="">— choose —</option>
      {options.map(([value, , text]) => <option key={value} value={value}>{text}</option>)}
    </select>;
  };
  const inputs: Record<ValueField, React.ReactNode> = {
    is_it: radios('is_it', [['true', true, 'yes'], ['false', false, 'no']]),
    role_family: select('role_family', families.map(family => [family.id, family.id, family.label_en])),
    entry_level: radios('entry_level', [['true', true, 'yes'], ['false', false, 'no'], ['null', null, 'not stated']]),
    experience_min_years: <input name="experience_min_years" required pattern="-|\d+([.,]\d+)?" size={6} placeholder="years or -"
      aria-label={fieldLabels.experience_min_years}
      defaultValue={previous && 'experience_min_years' in previous.values ? (previous.values.experience_min_years === null ? '-' : String(previous.values.experience_min_years)) : ''} />,
    education_level: select('education_level', [['null', null, 'not stated'], ...education.map(level => [level.id, level.id, level.label_en] as [string, unknown, string])]),
    remote: select('remote', [['null', null, 'not stated'], ['onsite', 'onsite', 'on site, no home office'], ['hybrid', 'hybrid', 'hybrid'], ['remote', 'remote', 'fully remote']]),
  };
  const wrong = new Set(previous?.wrong ?? []);
  const named = (item: ListItem) => [item.ai ? `AI${item.ai.requirement !== 'unknown' ? ` (${item.ai.requirement}${item.ai.min_level ? `, ${item.ai.min_level}` : ''})` : item.ai.min_level ? ` (${item.ai.min_level})` : ''}` : '',
    item.source ? `source${item.source.min_level ? ` (${item.source.min_level})` : ''}` : ''].filter(Boolean).join(' · ');

  return <section className="panel"><h2>{posting.title}</h2>
    <p>{posting.company} · {posting.posting_language ?? 'language unknown'} · {posting.sample ?? ''} sample{posting.url ? <> · <a className="text-link" href={posting.url} target="_blank" rel="noreferrer">posting</a></> : null}
      {previous ? ' · checked before: saving replaces your earlier verdicts' : ''}</p>
    <div className={styles.layout}>
      <div>
        <div className={styles.legend}><span className={styles.ai}>AI quote</span><span className={styles.x28}>source phrase</span><span className={styles.both}>both</span></div>
        <div className={styles.text}>{highlight(posting.text, quotes).map((segment, index) => segment.ai || segment.source
          ? <mark key={index} className={segment.ai && segment.source ? styles.both : segment.ai ? styles.ai : styles.x28}>{segment.text}</mark>
          : <span key={index}>{segment.text}</span>)}</div>
      </div>
      <form action={saveSpotCheck}>
        <input type="hidden" name="job" value={posting.id} />
        <input type="hidden" name="version" value={reviewVersion(posting)} />
        <p>Pick the correct value from the text, whatever the AI and the source say. “—” means no value.</p>
        <div className="table-scroll"><table><thead><tr><th>Field</th><th>Source</th><th>AI</th><th>Correct</th></tr></thead><tbody>
          {(Object.keys(fieldLabels) as ValueField[]).map(field => <tr key={field}><td>{fieldLabels[field]}</td>
            <td>{sourceValueFields.includes(field) ? label(field, posting.fields[field].source) : 'n/a'}</td>
            <td>{label(field, posting.fields[field].ai)}{posting.fields[field].evidence ? <div className={styles.quote}>“{posting.fields[field].evidence}”</div> : null}</td>
            <td>{inputs[field]}</td></tr>)}
        </tbody></table></div>
        <p>Every item below counts as right unless you mark it wrong: read each one. An item is right when the posting asks for it.</p>
        {(Object.keys(listLabels) as ListField[]).map(field => <div className="table-scroll" key={field}><table><thead><tr><th>{listLabels[field]}</th><th>Named by</th><th>Evidence</th><th>Wrong</th></tr></thead><tbody>
          {posting.lists[field].length ? posting.lists[field].map(item => <tr key={item.id}><td>{item.label}</td><td>{named(item)}</td>
            <td className={styles.quote}>{[item.ai?.evidence, item.source?.evidence].filter(Boolean).map(text => `“${text}”`).join(' · ')}</td>
            <td><label className={styles.wrong}><input type="checkbox" name="wrong" value={`${field}:${item.id}`} defaultChecked={wrong.has(`${field}:${item.id}`)} /> wrong</label></td></tr>)
            : <tr><td colSpan={4}>None named.</td></tr>}
        </tbody></table></div>)}
        {canSave ? <button type="submit">Save and open the next posting</button> : <p className="footnote">Only editors can save verdicts.</p>}
      </form>
    </div>
  </section>;
}
