// Shown answers (docs/radar-plan.md E7): in Tour and Grains the model answers with a short script through the
// `present` tool, and code checks it before anything is shown. The idea and the checks come from HackPowercoder's
// director (lib/director/validate.ts). Follow-up questions (E12) come with the script, or in Chat as the last line
// of the answer. No server imports: the page imports the types.

import type { ToolDefinition } from '../ai/openrouter';
import { numbersIn, strayLetters, ungroundedNumbers } from './check';
import type { Figure } from './types';

/** A cue: when `word` is spoken, the row of the step's figure with the label `row` lights up (or only the word). */
export type ScriptCue = { word: string; row: string | null };
/** One step of a shown answer: one sentence, said while the figure `figure` (an id of this answer's figures) is shown. */
export type ScriptStep = { say: string; figure: string | null; cues: ScriptCue[] };

export const SCRIPT_LIMITS = { steps: 6, say: 320, cues: 4, followUps: 3, followUp: 140 } as const;

export const presentTool: ToolDefinition = {
  name: 'present',
  description: 'Gives your answer as a short spoken presentation over the figures of your tool results. Call it once, last, after the data tools have answered, instead of writing the answer as text.',
  parameters: {
    type: 'object',
    properties: {
      steps: {
        type: 'array', minItems: 1, maxItems: SCRIPT_LIMITS.steps,
        description: 'The answer in 2 to 6 steps; together they follow the rules of a written answer.',
        items: {
          type: 'object',
          properties: {
            say: { type: 'string', description: 'One sentence, spoken while the figure is shown, in the language of the question. Only numbers from the tool results.' },
            figure: { type: 'string', description: 'The id of the figure whose numbers this step says, from that tool result\'s "figure" (such as "figure-1"). Every step that says a number needs one.' },
            cues: {
              type: 'array', maxItems: SCRIPT_LIMITS.cues,
              description: 'Up to 4 highlights, one for every group the sentence names (a canton, a skill, an employer). While the word is spoken, its row of the figure lights up.',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string', description: 'One or two words exactly as they stand in "say".' },
                  row: { type: 'string', description: 'The label of a row of the figure, exactly as in the tool result (often English).' },
                },
                required: ['word'], additionalProperties: false,
              },
            },
          },
          required: ['say'], additionalProperties: false,
        },
      },
      follow_ups: {
        type: 'array', maxItems: SCRIPT_LIMITS.followUps, items: { type: 'string' },
        description: '2 or 3 short questions the user could ask next and the data can answer, in the language of the question.',
      },
    },
    required: ['steps', 'follow_ups'], additionalProperties: false,
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const folded = (value: string) => value.normalize('NFC').toLocaleLowerCase();
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether `word` stands in `say` as a whole word or words (any case); "C" is not a word of "C#" or "C++". */
export function wordIn(word: string, say: string) {
  return new RegExp(`(?<![\\p{L}\\p{N}#+])${escape(folded(word))}(?![\\p{L}\\p{N}#+])`, 'u').test(folded(say));
}

/** The labels a cue can light up in a figure: its rows (and columns, series or numbers). */
export function rowLabels(figure: Figure): string[] {
  switch (figure.kind) {
    case 'bars': return figure.rows.map(row => row.label);
    case 'numbers': return figure.numbers.map(item => item.label);
    case 'trend': return figure.series.map(series => series.label);
    case 'table': return [...figure.rows.map(row => row.label), ...figure.columns];
  }
}

/**
 * The numbers of a sentence that belong to exactly one row of a figure: a percentage to its share, another number
 * to its count or change. Small whole numbers are words ("two skills"), so they point at nothing.
 */
function numberCues(figure: Figure, say: string): { word: string; row: string }[] {
  if (figure.kind !== 'bars' && figure.kind !== 'numbers') return [];
  return numbersIn(say).filter(number => number.percent || number.value > 12).flatMap(number => {
    const near = (value: number) => Math.abs(number.value - value) <= (number.decimals ? 0.05 : 0.5);
    const rows = figure.kind === 'bars'
      ? figure.rows.filter(row => (number.percent ? row.share !== null && near(row.share * 100) : near(Math.abs(row.value))))
      : figure.numbers.filter(item => numbersIn(item.value).some(value => value.percent === number.percent && near(value.value)));
    return rows.length === 1 ? [{ word: number.text, row: rows[0].label }] : [];
  });
}

/** Follow-up questions: short, distinct, at most three. */
export function cleanFollowUps(values: unknown): string[] {
  const out: string[] = [];
  for (const value of Array.isArray(values) ? values : []) {
    const question = text(value).replace(/^[-•\d.)\s]+/, '');
    if (question.length < 3 || question.length > SCRIPT_LIMITS.followUp) continue;
    if (out.some(other => folded(other) === folded(question))) continue;
    out.push(question);
    if (out.length === SCRIPT_LIMITS.followUps) break;
  }
  return out;
}

/** The line that ends a Chat answer with its follow-up questions: `>> First? | Second?`. */
const FOLLOW_UP_LINE = /\n?[ \t]*>>[^\n]*\s*$/;

/** Splits the follow-up line from a Chat answer. */
export function splitFollowUps(answer: string): { answer: string; followUps: string[] } {
  const match = answer.match(FOLLOW_UP_LINE);
  if (!match) return { answer: answer.trim(), followUps: [] };
  return { answer: answer.slice(0, match.index).trim(), followUps: cleanFollowUps(match[0].replace(/^\s*>>/, '').split('|')) };
}

/** What a streaming Chat answer shows: everything before a line that starts with ">" (the follow-up line on its way). */
export const shownDraft = (draft: string) => draft.replace(/(^|\n)[ \t]*>[\s\S]*$/, '').trimEnd();

/** The answer's text: the steps' sentences, one per line, so speech and highlights follow the steps. */
export const scriptText = (steps: ScriptStep[]) => steps.map(step => step.say).join('\n');

export type ScriptContext = { figures: Figure[]; grounds: number[]; question: string };
export type ScriptCheck =
  | { ok: true; steps: ScriptStep[]; followUps: string[]; dropped: string[] }
  | { ok: false; errors: string[] };

/**
 * Checks a script. Errors that would show something false fail it: a number no tool returned, a figure that does
 * not exist, an empty or overlong sentence, words in another writing system. Smaller slips are dropped and listed:
 * a cue word that is not in its sentence, a row that is not in the figure, steps beyond the sixth.
 * What the model left out is filled in, so the stage always has something to show: a step without a figure keeps
 * the one before (the first steps take the first one named, or the answer's first figure). Rows the sentence speaks
 * of without a cue get one: a row label that stands in it as it is ("Zürich", "Python"; not a table's columns such
 * as "yes" and "no", and no label under 3 letters), or a number that belongs to one row only ("Цюрихе" is not the
 * label "Zürich", but its 26% is).
 */
export function checkScript(raw: unknown, context: ScriptContext): ScriptCheck {
  const list = isRecord(raw) && Array.isArray(raw.steps) ? raw.steps : null;
  if (!list?.length) return { ok: false, errors: ['"steps" must be a list of 1 to 6 steps.'] };
  const errors: string[] = [], dropped: string[] = [], steps: ScriptStep[] = [];
  const figures = new Map(context.figures.map(figure => [figure.id, figure]));
  if (list.length > SCRIPT_LIMITS.steps) dropped.push(`steps after the ${SCRIPT_LIMITS.steps}th`);
  list.slice(0, SCRIPT_LIMITS.steps).forEach((entry, index) => {
    const name = `step ${index + 1}`;
    const say = isRecord(entry) ? text(entry.say) : '';
    if (!say) { errors.push(`${name}: "say" is empty.`); return; }
    if (say.length > SCRIPT_LIMITS.say) errors.push(`${name}: "say" is longer than ${SCRIPT_LIMITS.say} characters; say less in each step.`);
    const numbers = ungroundedNumbers(say, context.grounds);
    if (numbers.length) errors.push(`${name}: ${numbers.join(', ')} ${numbers.length > 1 ? 'do' : 'does'} not appear in any tool result.`);
    const stray = strayLetters(say, context.question);
    if (stray.length) errors.push(`${name}: words in another writing system: ${stray.join(', ')}.`);
    const id = isRecord(entry) ? text(entry.figure) : '';
    const figure = id ? figures.get(id) : undefined;
    if (id && !figure) errors.push(`${name}: there is no figure "${id}"; use one of ${[...figures.keys()].join(', ') || '(none: leave "figure" out)'}.`);
    const labels = figure ? rowLabels(figure) : [];
    const cues: ScriptCue[] = [];
    for (const cue of (isRecord(entry) && Array.isArray(entry.cues) ? entry.cues : [])) {
      const word = isRecord(cue) ? text(cue.word) : '';
      if (!word || !wordIn(word, say)) { dropped.push(`${name}: cue "${word}" is not in its sentence`); continue; }
      if (cues.some(other => folded(other.word) === folded(word))) continue;
      const asked = isRecord(cue) ? text(cue.row) : '';
      const row = asked ? labels.find(label => folded(label) === folded(asked)) ?? null : null;
      if (asked && !row) dropped.push(`${name}: row "${asked}" is not in ${figure ? figure.id : 'a figure'}`);
      cues.push({ word, row });
      if (cues.length === SCRIPT_LIMITS.cues) break;
    }
    steps.push({ say, figure: figure ? figure.id : null, cues });
  });
  if (errors.length) return { ok: false, errors };
  let shown = steps.find(step => step.figure)?.figure ?? context.figures[0]?.id ?? null;
  for (const step of steps) {
    step.figure ??= shown;
    shown = step.figure;
    const figure = step.figure ? figures.get(step.figure) : undefined;
    if (!figure) continue;
    const cued = new Set(step.cues.map(cue => cue.row));
    const add = (word: string, row: string) => {
      if (cued.has(row) || step.cues.filter(cue => cue.row).length >= SCRIPT_LIMITS.cues || step.cues.some(cue => folded(cue.word) === folded(word))) return;
      cued.add(row);
      step.cues.push({ word, row });
    };
    const rows = figure.kind === 'table' ? figure.rows.map(row => row.label) : rowLabels(figure);
    rows.filter(label => label.length >= 3 && wordIn(label, step.say))
      .sort((a, b) => folded(step.say).indexOf(folded(a)) - folded(step.say).indexOf(folded(b)))
      .forEach(label => add(label, label));
    numberCues(figure, step.say).forEach(cue => add(cue.word, cue.row));
  }
  return { ok: true, steps, followUps: cleanFollowUps(isRecord(raw) ? raw.follow_ups : null), dropped };
}

/** What the model is told when its script fails the check: one retry, then a plain text answer. */
export function scriptCorrection(errors: string[], retry: boolean) {
  return retry
    ? `Automatic check, not from the user: the script was not shown. ${errors.join(' ')} Call present again with these fixed.`
    : `Automatic check, not from the user: the script was not shown again. ${errors.join(' ')} Write the answer as plain text instead, using only numbers that the tools returned.`;
}
