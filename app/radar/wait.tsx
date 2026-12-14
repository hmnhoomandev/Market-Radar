'use client';

// AI Radar while it works (docs/guided-data-plan.md §4): the radar, the three phases with ticks, the time so far, how
// long answers usually took in this browser, and Stop.

import { useEffect, useState } from 'react';
import { PHASES, usualSeconds } from '../../lib/radar/phases';
import s from './radar.module.css';

const TIMES = 'market-radar-times';

const readTimes = (): number[] => {
  try {
    const stored = JSON.parse(localStorage.getItem(TIMES) ?? '[]') as unknown;
    return Array.isArray(stored) ? stored.filter(item => typeof item === 'number') : [];
  } catch { return []; }
};

/** Keeps how long an answer took, for "usually about" next time. */
export function rememberWait(seconds: number) {
  try { localStorage.setItem(TIMES, JSON.stringify([...readTimes(), seconds].slice(-9))); } catch { /* storage off */ }
}

export function RadarWait({ phase, detail, started, onStop }: { phase: number; detail: string; started: number; onStop: () => void }) {
  const [time, setTime] = useState<{ elapsed: number; usual: number | null }>({ elapsed: 0, usual: null });
  useEffect(() => {
    const tick = () => setTime({ elapsed: Math.max(0, Math.round((Date.now() - started) / 1000)), usual: usualSeconds(readTimes()) });
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [started]);
  const { elapsed, usual } = time;
  const late = usual !== null && elapsed > Math.max(usual * 1.5, usual + 5);
  return <div className={s.wait}>
    <div className={s.waitHead}>
      <span className={s.radar} aria-hidden="true" />
      <div>
        <b role="status">{PHASES[phase]}…</b>
        <span>{elapsed} s so far{late ? ' · taking longer than usual, still working' : usual !== null ? ` · usually about ${usual} s` : ''}</span>
      </div>
    </div>
    <ol>{PHASES.map((name, index) => <li key={name} data-state={index < phase ? 'done' : index === phase ? 'now' : undefined}>
      <i aria-hidden="true">{index < phase ? '✓' : index + 1}</i>{name}</li>)}</ol>
    <div className={s.waitFoot}>
      <span>{phase > 0 && detail ? detail : 'Still working, nothing is stuck.'}</span>
      <button type="button" className="quiet" onClick={onStop}>Stop</button>
    </div>
  </div>;
}
