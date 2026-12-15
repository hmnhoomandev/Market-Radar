// The last step of adding data: the AI reads the postings it has not seen. The amount is shown before anything is asked.

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './quality.module.css';
import { number } from '../../../lib/format';
import { configuredModel, keyStatus } from '../../../lib/ai/openrouter';
import type { Connection } from '../../../lib/data/db';
import { aiState } from '../../../lib/pipeline/ai-run';
import { readWithAi } from './ai-actions';
import { Refresh } from './refresh';
import { SubmitButton } from './submit';

const money = (value: number) => `USD ${value < 0.1 ? value.toFixed(3) : value.toFixed(2)}`;

export async function ReadWithAi({ db, editor, done, source }: { db: Connection; editor: boolean; /** Shown when there is nothing to read. */ done: ReactNode; /** The source just loaded, to keep its steps on screen. */ source?: string }) {
  const { estimate, running, failed } = await aiState(db, configuredModel());
  if (!running && estimate.to_read === 0) return done;
  // The key's limit is a free question; without it (no key, no network) the estimate still stands.
  const remaining = editor && !running ? await keyStatus().then(status => status.remaining, () => null) : null;
  return <section className={`panel ${s.step}`} aria-label="AI reading">
    <h2>{running ? 'The AI is reading' : 'One step left: let the AI read them'}</h2>
    <p>The AI reads each new posting text once: skills, level, languages and more. Jobs from sources without their own tags count on the market pages only after that.</p>
    {running ? <>
      <p className={s.found} role="status"><b>Reading…</b> {number(running.answered)} texts answered so far. This page follows along.</p>
      <Refresh />
    </> : <form className={s.review}>
      <p className={s.found}><b>{number(estimate.to_read)} {estimate.to_read === 1 ? 'text has' : 'texts have'} not been read.</b> Reading {estimate.to_read === 1 ? 'it' : 'them'} costs
        about {money(estimate.estimated_usd)}{remaining !== null && <>; the key has {money(remaining)} left</>}.</p>
      {failed && <p className="notice" role="alert">The last run stopped: {failed}</p>}
      {editor && <>
        <input type="hidden" name="texts" value={estimate.to_read} />
        {source && <input type="hidden" name="source" value={source} />}
        <div className={s.foot}>
          <Link className={s.plain} href="/quality">Not now</Link>
          <SubmitButton className={`button ${s['big-button']}`} formAction={readWithAi} busy="Starting…">Read {number(estimate.to_read)} {estimate.to_read === 1 ? 'text' : 'texts'} (about {money(estimate.estimated_usd)})</SubmitButton>
        </div>
      </>}
    </form>}
  </section>;
}
