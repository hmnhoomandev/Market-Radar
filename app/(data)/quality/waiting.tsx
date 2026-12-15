'use client';

// The one way the data page waits (docs/guided-data-plan.md §4): a radar at work, what is happening, how far it is and
// about how long it still takes. `Waiting` follows a background task; `PendingRadar` stands in a form whose answer is
// on the way, and shows only when that takes more than two seconds.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { TaskKind, TaskView } from '../../../lib/pipeline/tasks';
import s from './quality.module.css';

const texts: Record<TaskKind, { title: string; text: string; count: (done: number, total: number) => string; stopped: string; again: string }> = {
  fetch: { title: 'Downloading postings', text: 'TechMap sends 10 at a time.', count: (done, total) => `${done} of ${total} requests`, stopped: 'The download stopped', again: 'Continue' },
  load: { title: 'Loading into the database', text: 'Removing repeats and saving.', count: () => '', stopped: 'The load stopped', again: 'Try again' },
  ai: { title: 'The AI is reading', text: 'Level, skills and languages of each new posting.', count: (done, total) => (done >= total ? 'Saving what it found…' : `${done} of ${total} texts read`), stopped: 'The reading stopped', again: 'Continue' },
};

/** Lost contact for this long, the card says so instead of turning for ever. */
const SILENT_MS = 60_000;

const headcountDownload = { ...texts.fetch, text: 'Headcount Labs sends up to 250 at a time.', count: (done: number, total: number) => (total > 1 ? `${done} of ${total} searches` : '') };
const textsFor = (task: TaskView) => (task.kind === 'fetch' && task.retry.includes('add=headcount') ? headcountDownload : texts[task.kind]);

const span = (seconds: number) => (seconds >= 90 ? `about ${Math.round(seconds / 60)} min` : `about ${Math.max(1, Math.round(seconds))} s`);

const Radar = ({ still }: { still?: boolean }) => <div className={s.radar} data-still={still || undefined} aria-hidden="true">
  <i /><i /><i />
  <b />
</div>;

function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function Waiting({ initial }: { initial: TaskView }) {
  const [task, setTask] = useState(initial);
  const [heard, setHeard] = useState<number | null>(null);
  const router = useRouter();
  const now = useNow();

  useEffect(() => {
    if (task.status !== 'running') return;
    const ask = async () => {
      try {
        const response = await fetch(`/api/data/task?id=${task.id}`, { cache: 'no-store' });
        if (!response.ok) return;
        setTask(await response.json() as TaskView);
        setHeard(Date.now());
      } catch { /* the next second asks again */ }
    };
    void ask();
    const timer = setInterval(() => void ask(), 1000);
    return () => clearInterval(timer);
  }, [task.id, task.status]);

  // When it has finished: on to the result, at once or as soon as the tab is looked at again. The tab says so meanwhile.
  useEffect(() => {
    if (task.status === 'running') return;
    document.title = `${task.status === 'ok' ? '✓ Done' : '! Stopped'} · Market Radar`;
    const href = task.status === 'ok' ? task.href : null;
    if (!href) return;
    const go = () => { if (!document.hidden) router.replace(href); };
    go();
    document.addEventListener('visibilitychange', go);
    return () => document.removeEventListener('visibilitychange', go);
  }, [task.status, task.href, router]);

  const words = textsFor(task);
  if (task.status === 'failed') {
    return <section className={`panel ${s.step}`} role="alert">
      <h2>{words.stopped}</h2>
      <p>{task.error}</p>
      <div className={s.foot}>
        <Link className={s.plain} href="/quality">Back to Sources</Link>
        <Link className={`button ${s['big-button']}`} href={task.retry}>{words.again}</Link>
      </div>
    </section>;
  }

  const silent = now !== null && heard !== null && now - heard > SILENT_MS;
  const elapsed = now === null ? 0 : Math.max(0, (now - task.startedAt) / 1000);
  const share = task.total ? Math.min(1, task.done / task.total) : null;
  // The measured pace once there is one, the estimate from earlier tasks until then.
  const left = share && share > 0.05 ? elapsed / share - elapsed : task.expectedSeconds - elapsed;
  const late = elapsed > task.expectedSeconds * 1.5 && elapsed > 10;
  const time = task.status === 'ok' ? 'Done.' : silent ? 'No answer from the server for a minute. It may have stopped: reload the page.'
    : late ? `${span(elapsed)} so far · taking longer than usual, still working`
      : `${span(elapsed)} so far · ${left > 0 ? `${span(left)} left` : 'almost done'}`;

  return <section className={`panel ${s.step} ${s.waiting}`} aria-label={words.title}>
    <Radar still={silent || task.status === 'ok'} />
    <div>
      <h2 role="status">{words.title}</h2>
      <p>{words.text}</p>
      <div className={s.progress} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={share === null ? undefined : Math.round(share * 100)} data-unknown={share === null || undefined}>
        <i style={share === null ? undefined : { width: `${share * 100}%` }} />
      </div>
      <p className={s.budgetText}><span>{task.total ? words.count(task.done, task.total) : ''}</span><span suppressHydrationWarning>{now === null ? '' : time}</span></p>
      <p className={s.dim}>You may leave this page: it keeps going and saves as it goes. <Link className="text-link" href="/quality">Back to Sources</Link></p>
    </div>
  </section>;
}

/** Inside a form: while its answer is on the way for more than two seconds, the radar says what is going on. */
export function PendingRadar({ title, seconds }: { title: string; seconds: number }) {
  const { pending } = useFormStatus();
  return pending ? <Slow title={title} seconds={seconds} /> : null;
}

function Slow({ title, seconds }: { title: string; seconds: number }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setElapsed(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (elapsed < 2) return null;
  return <div className={`${s.waiting} ${s.small}`} role="status">
    <Radar />
    <div><b>{title}</b><p className={s.note}>{elapsed} s so far · {elapsed > seconds * 1.5 ? 'taking longer than usual, still working' : `usually ${span(seconds)}`}</p></div>
  </div>;
}
