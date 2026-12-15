// The frame of the guided Sources tab (docs/guided-data-plan.md §3): the one next step, the steps of adding data, the
// choice of a source, the end of it, and the short account of how it all works.

import Link from 'next/link';
import s from './quality.module.css';
import type { NextStep } from '../../../lib/pipeline/next-step';

export type FlowKind = 'techmap' | 'file' | 'headcount';
const names: Record<FlowKind, string[]> = {
  techmap: ['Source', 'What', 'Download', 'Load', 'AI reading'],
  file: ['Source', 'File', 'Check', 'Load', 'AI reading'],
  headcount: ['Source', 'Download', 'Portion', 'Load', 'AI reading'],
};

/** The five steps, with the finished ones ticked. */
export function FlowSteps({ kind, at }: { kind: FlowKind; at: number }) {
  return <ol className={s.steps} aria-label="Steps">{names[kind].map((name, index) =>
    <li key={name} data-state={index < at ? 'done' : index === at ? 'now' : undefined} aria-current={index === at ? 'step' : undefined}>
      <span aria-hidden="true">{index < at ? '✓' : index + 1}</span>{name}{index < at && <span className="sr-only">done</span>}
    </li>)}
  </ol>;
}

export function NextStepCard({ step }: { step: NextStep }) {
  return <section className={`panel ${s.next}`} aria-label="Your next step">
    <div>
      <p className={s.kicker}>Your next step</p>
      <h2>{step.title}</h2>
      <p>{step.text}</p>
    </div>
    <Link className={`button ${s['big-button']} ${s.halo}`} href={step.href}>{step.button}</Link>
  </section>;
}

export function ChooseSource() {
  return <>
    <FlowSteps kind="techmap" at={0} />
    <section className={`panel ${s.step}`} aria-label="Source">
      <h2>Where do the postings come from?</h2>
      <p>Pick one. You can stop at any step; nothing is stored before you press Load.</p>
      <div className={s.choices}>
        <Link href="/quality?add=headcount" data-main><small>All levels</small><b>Get from Headcount Labs</b>Downloads for you. Free, you choose how many to load.</Link>
        <Link href="/quality?add=techmap"><small>Beginner filter</small><b>Get from TechMap</b>Downloads for you. Free plan, 10 postings a request.</Link>
        <Link href="/quality?add=file"><small>You have a file</small><b>Upload a file</b>Excel (.xlsx), CSV, JSON or TXT, up to 20 MB.</Link>
      </div>
    </section>
  </>;
}

export function AllDone({ loaded }: { loaded: number | null }) {
  return <section className={`panel ${s.done}`} role="status">
    <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="34" fill="var(--real-bg)" />
      <path d="M22 37l10 10 19-21" fill="none" stroke="var(--up)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    <h2>All done</h2>
    <p>{loaded ? `${loaded} new jobs loaded and read.` : 'Every posting text has been read.'} The market pages use them now.</p>
    <div className="actions">
      <Link className={`button ${s['big-button']}`} href="/quality?tab=quality">See the data quality</Link>
      <Link className={s.plain} href="/quality">Back to Sources</Link>
    </div>
  </section>;
}

export function HowItWorks() {
  return <details className={`panel ${s.how}`}>
    <summary>How it works</summary>
    <ol>
      <li><b>Get postings</b> from Headcount Labs or TechMap, or upload a file. A download uses the free plan; nothing is stored in the job tables yet.</li>
      <li><b>Look, then load.</b> Before loading you see what is new, already known, unreadable or not IT. A job that two sources send is stored once.</li>
      <li><b>The AI reads</b> each new text once and finds the level, the skills and the languages. It costs a little money, shown before you press.</li>
      <li><b>Check the quality</b> on the Quality tab: compare what the AI says with the text. A correction you make counts at once.</li>
    </ol>
  </details>;
}
