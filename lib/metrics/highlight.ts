// Marks the quotes behind a posting's values in its text (docs/insights-plan.md I9). The quotes were checked
// against the normalised text (lib/ai/verify.ts), so they are found here the same way: case, accents and
// punctuation are ignored, words must match whole, and "..." splits a quote into parts that are marked one by
// one. A quote that cannot be placed is simply not marked; its tooltip on the value still shows it.

export type Quote = { quote: string; label: string };
export type Segment = { text: string; labels: string[] };

const separator = /[\s\-–—_./\\,;:()[\]{}"'`´’!?|&]/;
const wordChar = /[\p{L}\p{N}+#]/u;

/** The text in a loose form for matching, and for each of its characters the index in the original text. */
function loose(text: string) {
  let value = '';
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    if (separator.test(char)) {
      if (value && !value.endsWith(' ')) {
        value += ' ';
        origin.push(index);
      }
    } else {
      const plain = char.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}+/gu, '');
      for (const part of plain) {
        value += part;
        origin.push(index);
      }
    }
    index += char.length;
  }
  return { value, origin };
}

/** Where each quote (or each part of it) stands in the text, as [start, end) ranges of the original text. */
export function quoteRanges(text: string, quotes: Quote[]) {
  const haystack = loose(text);
  const ranges: { start: number; end: number; label: string }[] = [];
  for (const { quote, label } of quotes) {
    for (const raw of quote.split(/\[?(?:\.\.\.|…)\]?/)) {
      const part = loose(raw).value.trim();
      if (part.replace(/ /g, '').length < 2) continue;
      for (let at = haystack.value.indexOf(part); at >= 0; at = haystack.value.indexOf(part, at + 1)) {
        const before = haystack.value[at - 1] ?? ' ';
        const after = haystack.value[at + part.length] ?? ' ';
        if (wordChar.test(before) || wordChar.test(after)) continue;
        const last = haystack.origin[at + part.length - 1];
        ranges.push({ start: haystack.origin[at], end: last + (text.codePointAt(last)! > 0xffff ? 2 : 1), label });
        break;
      }
    }
  }
  return ranges;
}

/** The text cut into plain and marked pieces; overlapping quotes merge into one mark that names all their values. */
export function highlight(text: string, quotes: Quote[]): Segment[] {
  const ranges = quoteRanges(text, quotes).sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: { start: number; end: number; labels: string[] }[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start < last.end) {
      last.end = Math.max(last.end, range.end);
      if (!last.labels.includes(range.label)) last.labels.push(range.label);
    } else merged.push({ start: range.start, end: range.end, labels: [range.label] });
  }
  const segments: Segment[] = [];
  let at = 0;
  for (const range of merged) {
    if (range.start > at) segments.push({ text: text.slice(at, range.start), labels: [] });
    segments.push({ text: text.slice(range.start, range.end), labels: range.labels });
    at = range.end;
  }
  if (at < text.length) segments.push({ text: text.slice(at), labels: [] });
  return segments;
}
