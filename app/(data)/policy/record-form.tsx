'use client';

// The form for a People & policy record (docs/insights-plan.md I11), with Human's fields from main. The statistic
// fields show only for a statistic. React resets a form after its action; after an error the form is drawn again
// (a new key) from what was typed, so the record type and the fields stay as the editor left them.

import { useActionState, useState } from 'react';
import { saveContextAction, type RecordState } from './actions';
import type { ContextCategory, ContextRecord } from '../../../lib/context';
import s from './policy.module.css';

export function RecordForm({ id, category = 'regulation', record }: { id?: string; category?: ContextCategory; record?: ContextRecord }) {
  const [state, action, pending] = useActionState<RecordState, FormData>(saveContextAction, null);
  return <form key={state?.attempt ?? 'start'} action={action} className={s.recordForm}>
    {id && <input type="hidden" name="id" value={id} />}
    <Fields category={state?.category ?? category} values={state?.values ?? record ?? {}} disclosure={state?.disclosure ?? false} />
    <div className={s.formRow}>
      <button disabled={pending}>{pending ? 'Saving…' : 'Save for review'}</button>
      <span className={s.hint}>A saved record waits for an editor to check it against the reference and publish it.</span>
    </div>
    {state?.error && <p className="notice" role="alert">{state.error}</p>}
  </form>;
}

function Fields({ category: initial, values, disclosure }: { category: ContextCategory; values: Partial<ContextRecord>; disclosure: boolean }) {
  const [category, setCategory] = useState<ContextCategory>(initial);
  const field = (key: keyof ContextRecord) => (key === 'value' && values.value === 'Suppressed' ? '' : values[key] ?? '');
  return <>
    <div className={s.fields}>
      <label>Record type
        <select name="category" defaultValue={initial} onChange={event => setCategory(event.currentTarget.value as ContextCategory)}>
          <option value="regulation">Rule change</option>
          <option value="statistic">Population statistic</option>
        </select>
      </label>
      <label>Title<input name="title" defaultValue={field('title')} maxLength={160} required /></label>
      <label>Geography or jurisdiction<input name="geography" defaultValue={field('geography')} maxLength={120} required placeholder="Switzerland" /></label>
      <label>Reference period or effective date<input name="period" defaultValue={field('period')} maxLength={120} required placeholder="31 December 2025" /></label>
      <label className={s.wide}>Official reference (admin.ch or ch.ch, HTTPS)
        <input type="url" name="reference" defaultValue={field('reference')} maxLength={500} required placeholder="https://www.sem.admin.ch/…" /></label>
      <label className={s.wide}>Plain-language explanation and what it means for Powercoders
        <textarea name="explanation" defaultValue={field('explanation')} maxLength={1200} rows={3} required /></label>
      {category === 'statistic' && <>
        <label className={s.wide}>Population: who is counted<input name="population" defaultValue={field('population')} maxLength={240} required
          placeholder="People with temporary protection status S at year end" /></label>
        <label>Unit<input name="unit" defaultValue={field('unit')} maxLength={40} required placeholder="people" /></label>
        <label>Value<input name="value" inputMode="decimal" defaultValue={field('value')} maxLength={20} required pattern="[0-9’' ]+(\.[0-9]+)?" /></label>
      </>}
    </div>
    {category === 'statistic' && <label className={s.check}>
      <input type="checkbox" name="disclosure" defaultChecked={disclosure} />
      <span>Disclosure checked: the number is a published aggregate and identifies no one. Counts below 5 people are shown as suppressed.</span>
    </label>}
  </>;
}
