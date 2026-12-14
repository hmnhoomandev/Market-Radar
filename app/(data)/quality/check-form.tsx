'use client';

// One posting of a check (docs/guided-data-plan.md §5): the text beside the six values the AI reads. In a random check
// the person picks each value first and sees the AI's answer after, so that the answer cannot lead them. Otherwise the
// AI's value is shown, to be marked right or wrong. A wrong value is corrected on the spot.

import Link from 'next/link';
import { useState } from 'react';
import s from './quality.module.css';
import { saveAnswer } from './check-actions';
import { SubmitButton } from './submit';

export type CheckField = {
  name: string; label: string;
  /** The AI's value and its words, the options a person can pick (value, words) and the quote it rests on. */
  ai: string; aiLabel: string; options: [string, string][]; evidence: string | null;
};
export type Segment = { text: string; marked: boolean };
export type CheckItem = { key: string; kind: string; label: string; evidence: string | null };

export type CheckProps = {
  mode: 'random' | 'doubtful' | 'search'; ids: string[]; at: number; job: string; version: string;
  segments: Segment[]; fields: CheckField[]; items: CheckItem[];
};

export function CheckForm({ mode, ids, at, job, version, segments, fields, items }: CheckProps) {
  const blind = mode === 'random';
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<Record<string, boolean>>({});
  const [compared, setCompared] = useState(false);
  const reveal = !blind || compared;
  /** The value the person holds to be true, or '' while open. */
  const truth = (field: CheckField) => picked[field.name] ?? '';
  const answered = fields.filter(field => truth(field)).length;
  const complete = answered === fields.length;

  return <>
    <div className={s.checkHead}>
      <b>Posting {at + 1} of {ids.length}</b>
      <div className={s.budget} aria-hidden="true"><i style={{ width: `${(100 * at) / ids.length}%` }} /></div>
      <span>{answered} of {fields.length} answered</span>
    </div>
    <div className={s.checkGrid}>
      <div className={s.posting} tabIndex={0} aria-label="Text of the posting">
        {segments.map((segment, index) => (reveal && segment.marked ? <mark key={index}>{segment.text}</mark> : <span key={index}>{segment.text}</span>))}
      </div>
      <form action={saveAnswer} className={s.facts}>
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="ids" value={ids.join(',')} />
        <input type="hidden" name="at" value={at} />
        <input type="hidden" name="job" value={job} />
        <input type="hidden" name="version" value={version} />
        <p>{blind ? (compared ? 'Here is what the AI said. Change your answer only if the text shows you were wrong.' : 'Read the text and pick each value. The AI’s answer comes after.')
          : 'Does the text say what the AI says? The marked words are what it rests on.'}</p>
        {fields.map(field => {
          const value = truth(field);
          const isWrong = wrong[field.name] === true;
          const same = value === field.ai;
          return <fieldset key={field.name} className={s.fact} data-state={!value ? undefined : reveal ? (same ? 'right' : 'wrong') : 'open'}>
            <legend>{field.label}</legend>
            <input type="hidden" name={field.name} value={value} />
            {blind ? <>
              <select aria-label={field.label} value={value} onChange={event => setPicked({ ...picked, [field.name]: event.target.value })}>
                <option value="">— choose —</option>
                {field.options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
              </select>
              {compared && <span className={s.verdict}>AI: <b>{field.aiLabel}</b> {same ? '✓ the same' : '✗ differs'}</span>}
            </> : <>
              <b className={s.aiValue}>{field.aiLabel}</b>
              <span className={s.yesNo}>
                <button type="button" data-tone="ok" aria-pressed={same && !isWrong}
                  onClick={() => { setWrong({ ...wrong, [field.name]: false }); setPicked({ ...picked, [field.name]: field.ai }); }}>Right</button>
                <button type="button" data-tone="no" aria-pressed={isWrong}
                  onClick={() => { setWrong({ ...wrong, [field.name]: true }); setPicked({ ...picked, [field.name]: '' }); }}>Wrong</button>
              </span>
              {isWrong && <label className={s.fix}>Correct value
                <select value={value} onChange={event => setPicked({ ...picked, [field.name]: event.target.value })}>
                  <option value="">— choose —</option>
                  {field.options.filter(([option]) => option !== field.ai).map(([option, text]) => <option key={option} value={option}>{text}</option>)}
                </select></label>}
            </>}
            {reveal && field.evidence && <q>{field.evidence}</q>}
          </fieldset>;
        })}
        {reveal && items.length > 0 && <details>
          <summary>Skills and languages the AI named ({items.length}): mark what is wrong</summary>
          <ul>{items.map(item => <li key={item.key}><label><input type="checkbox" name="wrong" value={item.key} /> <b>{item.label}</b> <small>{item.kind}</small></label>
            {item.evidence && <q>{item.evidence}</q>}</li>)}</ul>
        </details>}
        <div className={s.foot}>
          <Link className={s.plain} href="/quality?tab=quality">Stop checking</Link>
          {!blind && <button type="button" className={s.plain}
            onClick={() => { setWrong({}); setPicked(Object.fromEntries(fields.map(field => [field.name, field.ai]))); }}>Everything is right</button>}
          {blind && !compared
            ? <button key="compare" type="button" className={`button ${s['big-button']}`} disabled={!complete}
              onClick={event => { event.preventDefault(); setCompared(true); }}>Compare with the AI</button>
            : <SubmitButton key="save" className={`button ${s['big-button']}`} busy="Saving…" disabled={!complete}>{at + 1 < ids.length ? 'Save and next' : 'Save and see the result'}</SubmitButton>}
        </div>
      </form>
    </div>
  </>;
}
