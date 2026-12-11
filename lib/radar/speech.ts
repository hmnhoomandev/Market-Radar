// How an answer is read and spoken (docs/radar-plan.md E8, E12). The server and the page parse the answer the same
// way: the server speaks its words, and the page highlights the word being spoken. Each word keeps its place in
// the answer's text, so the k-th timing from ElevenLabs marks the k-th word on the screen. No server imports.

/** A piece of a line: plain or **bold** text, with `at` its offset in the answer. */
export type Run = { text: string; at: number; bold: boolean };
/** A paragraph or a list; each line is a list of runs. */
export type Block = { kind: 'p' | 'ul' | 'ol'; lines: Run[][] };

const ITEM = /^([-*•]|\d+[.)])\s+/;
const HEADING = /^#+\s*/;

/** The answer as paragraphs, lists and **bold**; nothing else is interpreted. */
export function parseRich(text: string): Block[] {
  const groups: { text: string; at: number }[][] = [];
  let group: { text: string; at: number }[] = [];
  let at = 0;
  for (const raw of text.split('\n')) {
    const lead = raw.length - raw.trimStart().length;
    if (raw.trim()) group.push({ text: raw.trim(), at: at + lead });
    else if (group.length) { groups.push(group); group = []; }
    at += raw.length + 1;
  }
  if (group.length) groups.push(group);
  return groups.map(lines => {
    const list = lines.every(line => ITEM.test(line.text));
    const marker = list ? ITEM : HEADING;
    return {
      kind: list ? (/^\d/.test(lines[0].text) ? 'ol' : 'ul') : 'p',
      lines: lines.map(line => {
        const skip = marker.exec(line.text)?.[0].length ?? 0;
        return inline(line.text.slice(skip), line.at + skip);
      }),
    };
  });
}

function inline(text: string, at: number): Run[] {
  const runs: Run[] = [];
  let last = 0;
  for (const match of text.matchAll(/\*\*[^*]+\*\*/g)) {
    if (match.index > last) runs.push({ text: text.slice(last, match.index), at: at + last, bold: false });
    runs.push({ text: match[0].slice(2, -2), at: at + match.index + 2, bold: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), at: at + last, bold: false });
  return runs;
}

/** One spoken word: where it is in the answer (`from`–`to`) and in the spoken text (`said`–`saidEnd`). */
export type SpokenWord = { from: number; to: number; said: number; saidEnd: number };
export type SpeechPlan = { text: string; words: SpokenWord[] };

/** Answers are read up to about this many characters, in whole lines (a long list is better read than heard). */
export const SPEECH_LIMIT = 1800;
const isWord = (token: string) => /[\p{L}\p{N}]/u.test(token);

/**
 * What is spoken: the answer's words without the markup, a full stop after a line that has none (so a list is
 * read with pauses), up to SPEECH_LIMIT characters in whole lines.
 */
export function speechPlan(answer: string, limit = SPEECH_LIMIT): SpeechPlan {
  let text = '';
  const words: SpokenWord[] = [];
  for (const block of parseRich(answer)) {
    for (const runs of block.lines) {
      // UTF-16 units, so every offset counts as JavaScript strings do.
      const chars = runs.flatMap(run => run.text.split('').map((char, index) => ({ char, at: run.at + index })));
      let line = '';
      const lineWords: SpokenWord[] = [];
      let token: { text: string; from: number; to: number } | null = null;
      const close = () => {
        if (!token) return;
        const start = text.length + (text ? 1 : 0) + line.length + (line ? 1 : 0);
        if (isWord(token.text)) lineWords.push({ from: token.from, to: token.to, said: start, saidEnd: start + token.text.length });
        line += (line ? ' ' : '') + token.text;
        token = null;
      };
      for (const { char, at } of chars) {
        if (/\s/.test(char)) close();
        else if (token) { token.text += char; token.to = at + char.length; }
        else token = { text: char, from: at, to: at + char.length };
      }
      close();
      if (!line) continue;
      if (!/[.!?:;…]$/.test(line)) line += '.';
      const next = (text ? text + '\n' : '') + line;
      if (next.length > limit && text) return { text, words };
      text = next;
      words.push(...lineWords);
    }
  }
  return { text, words };
}

/**
 * The start and end of each spoken word, in seconds, from ElevenLabs' character timings for `plan.text`. If the
 * characters do not line up with the text (unexpected), the words are spread over the audio by their length.
 */
export function wordTimes(plan: SpeechPlan, alignment: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): [number, number][] {
  const starts = alignment.character_start_times_seconds, ends = alignment.character_end_times_seconds;
  if (alignment.characters.join('') === plan.text) {
    // Which timed character each unit of the text belongs to (a character may be two units).
    const owner: number[] = [];
    alignment.characters.forEach((char, index) => { for (let unit = 0; unit < char.length; unit++) owner.push(index); });
    return plan.words.map(word => [round(starts[owner[word.said]]), round(ends[owner[word.saidEnd - 1]])]);
  }
  const total = ends.at(-1) ?? 0;
  const length = Math.max(1, plan.text.length);
  return plan.words.map(word => [round((word.said / length) * total), round((word.saidEnd / length) * total)]);
}

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;
