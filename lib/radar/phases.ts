// What AI Radar is doing while the user waits (docs/guided-data-plan.md §4): three phases, told by the events of the
// answer as they arrive. A phase is never taken back.

import type { RadarEvent } from './types';

export const PHASES = ['Reading your question', 'Looking up the numbers', 'Writing the answer'] as const;

export function phaseAfter(phase: number, event: RadarEvent['type']) {
  if (event === 'status') return Math.max(phase, 1);
  if (event === 'figure' || event === 'delta' || event === 'script') return PHASES.length - 1;
  return phase;
}

/** The middle of the latest waiting times in seconds, or null before the first answer. */
export function usualSeconds(times: number[]) {
  if (!times.length) return null;
  const sorted = [...times].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(sorted.length / 2)]);
}
