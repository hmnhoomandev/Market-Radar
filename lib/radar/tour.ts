// AI Radar's Tour and Grains (docs/radar-plan.md E2, E10, E11): while an answer is spoken, the stage shows each
// step's figure (its page in Tour, its jobs as grains in Grains) and lights the rows its cue words name. This file
// turns a script into frames keyed by spoken words, and estimates word times when there is no audio (E8). No
// server imports: the page uses it.

import type { ScriptStep } from './script';
import { wordIn } from './script';
import { speechPlan, type SpeechPlan } from './speech';
import type { Figure } from './types';

/** What the stage shows: a page of the site and the panel in the spotlight (Tour), or where its jobs are (Grains). */
export type TourView = { href: string; target: string; title: string; grains?: string };
/** From the spoken word `word` on, the stage shows `view` with `rows` lit. */
export type TourFrame = { word: number; step: number; view: TourView | null; rows: string[] };

/** The view of a figure, or null when it has none. */
export const figureView = (figure: Figure | undefined): TourView | null =>
  figure?.view ? { href: figure.view.href, target: figure.view.target, title: figure.title, ...(figure.grains ? { grains: figure.grains } : {}) } : null;

/** The first word that ends after a place in the text (the word at that place, or the next one). */
const wordAt = (plan: SpeechPlan, offset: number) => {
  const index = plan.words.findIndex(word => word.to > offset);
  return index < 0 ? plan.words.length : index;
};

/** Where a cue word stands in its sentence (as `wordIn` finds it), or -1. */
function cueOffset(word: string, say: string) {
  const lower = say.toLocaleLowerCase();
  const needle = word.toLocaleLowerCase();
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + 1)) {
    if (wordIn(word, say.slice(Math.max(0, at - 1), at + word.length + 1))) return at;
  }
  return -1;
}

/**
 * The frames of an answer. A script's answer is its steps' sentences, one per line (scriptText): each step starts a
 * frame with its figure's view and nothing lit, and each cue lights its row from its word on, until the next named
 * row or the end of the sentence (docs/radar-refine-plan.md F6). Rows named within TOGETHER words of each other
 * ("Python and SQL"), with no number between them, stay lit together. Without a script the first figure is shown for the whole answer.
 */
const TOGETHER = 2;

export function tourFrames(text: string, steps: ScriptStep[] | null, figures: Figure[]): TourFrame[] {
  const byId = new Map(figures.map(figure => [figure.id, figure]));
  if (!steps?.length) {
    const view = figureView(figures.find(figure => figure.view));
    return view ? [{ word: 0, step: 0, view, rows: [] }] : [];
  }
  const plan = speechPlan(text);
  const frames: TourFrame[] = [];
  let at = 0;
  steps.forEach((step, index) => {
    const start = text.indexOf(step.say, at);
    const from = start < 0 ? at : start;
    at = from + step.say.length;
    const view = figureView(step.figure ? byId.get(step.figure) : undefined);
    frames.push({ word: wordAt(plan, from), step: index, view, rows: [] });
    const cues = step.cues
      .map(cue => { const at = cueOffset(cue.word, step.say); return { row: cue.row, at, end: at + cue.word.length }; })
      .filter((cue): cue is { row: string; at: number; end: number } => cue.row !== null && cue.at >= 0)
      .sort((a, b) => a.at - b.at);
    let lit: string[] = [];
    let last = -Infinity, ended = 0;
    for (const cue of cues) {
      const word = wordAt(plan, from + cue.at);
      // A number between two names makes them two items of a list ("Vaud (90), Bern (77)").
      const near = word - last <= TOGETHER && !/\d/.test(step.say.slice(ended, cue.at));
      last = word;
      ended = cue.end;
      if (near && lit.includes(cue.row)) continue;
      lit = near ? [...lit, cue.row] : [cue.row];
      frames.push({ word, step: index, view, rows: lit });
    }
  });
  return frames;
}

/** The frame on screen while word `word` is spoken (the last one that has started); the first before any word. */
export function frameAt(frames: TourFrame[], word: number): TourFrame | null {
  let found: TourFrame | null = frames[0] ?? null;
  for (const frame of frames) if (frame.word <= word) found = frame;
  return found;
}

/** Seconds per spoken character when there is no audio: about 170 words a minute, a little slower than ElevenLabs. */
export const SECONDS_PER_CHARACTER = 0.062;

/** Word times estimated from the spoken text, for answers without audio (E8): each word at its place in the text. */
export function estimatedTimes(plan: SpeechPlan): [number, number][] {
  return plan.words.map(word => [word.said * SECONDS_PER_CHARACTER, word.saidEnd * SECONDS_PER_CHARACTER]);
}
