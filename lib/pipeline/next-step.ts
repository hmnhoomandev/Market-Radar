// "Your next step" on Data Sources and Quality (docs/guided-data-plan.md §3): the one thing to do now, chosen from the
// state of the data, first match wins. Pure, so that the order is tested.

import { dayLabel, number } from '../format';

export type DataState = {
  /** A download, load or AI run that is under way. */
  running: { id: string | null; label: string } | null;
  /** A download that waits to be loaded. */
  waiting: { id: string } | null;
  /** Posting texts the AI has not read, and about what reading them costs. */
  unread: { texts: number; usd: number };
  /** A source whose postings nobody has checked by eye. */
  unchecked: string | null;
  /** The last day loaded from TechMap, YYYY-MM-DD. */
  loadedThrough: string | null;
  /** Downloaded Headcount Labs postings, when none of them is loaded yet. */
  trial?: number | null;
};

export type NextStep = { kind: 'watch' | 'load' | 'read' | 'check' | 'add'; title: string; text: string; button: string; href: string };

const money = (value: number) => `USD ${value < 0.1 ? value.toFixed(3) : value.toFixed(2)}`;

export function nextStep(state: DataState): NextStep {
  if (state.running) {
    return {
      kind: 'watch', title: `${state.running.label} is running`, text: 'It keeps going while you do something else.',
      button: 'Watch it', href: state.running.id ? `/quality?task=${state.running.id}` : '/quality?add=ai',
    };
  }
  if (state.waiting) {
    return {
      kind: 'load', title: 'Load the downloaded postings', text: 'They are downloaded and wait for you. Look at what the load would do, then load.',
      button: 'Look and load', href: `/quality?upload=${state.waiting.id}`,
    };
  }
  if (state.trial) {
    return {
      kind: 'load', title: 'Try a portion of the Headcount Labs postings', text: `${number(state.trial)} are downloaded. Load about 300 first and check them.`,
      button: 'Choose the portion', href: '/quality?add=headcount',
    };
  }
  if (state.unread.texts > 0) {
    const { texts, usd } = state.unread;
    return {
      kind: 'read', title: `Let the AI read ${number(texts)} new ${texts === 1 ? 'posting' : 'postings'}`,
      text: `Skills, level and languages come from this step. About ${money(usd)}.`,
      button: 'Read with AI', href: '/quality?add=ai',
    };
  }
  if (state.unchecked) {
    return {
      kind: 'check', title: `Check the ${state.unchecked} postings with your own eyes`, text: 'Nobody has checked what the AI says about them. 5 postings take about 5 minutes.',
      button: 'Open the Quality tab', href: '/quality?tab=quality',
    };
  }
  return {
    kind: 'add', title: 'Add newer job postings',
    text: `${state.loadedThrough ? `TechMap is loaded up to ${dayLabel(state.loadedThrough)}. ` : ''}About 5 minutes, step by step.`,
    button: 'Add data', href: '/quality?add=source',
  };
}

/** The days between the last day loaded and yesterday that nothing was loaded for, or null when there are none. */
export function missingDays(loadedThrough: string | null, today: string) {
  if (!loadedThrough) return null;
  const day = 24 * 60 * 60 * 1000;
  const from = new Date(Date.parse(loadedThrough) + day).toISOString().slice(0, 10);
  const to = new Date(Date.parse(today) - day).toISOString().slice(0, 10);
  return from <= to ? { from, to, days: (Date.parse(to) - Date.parse(from)) / day + 1 } : null;
}
