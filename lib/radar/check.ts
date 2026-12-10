// The number check (docs/radar-plan.md E15): every number in an answer must come from the data of this question:
// a tool result, the question or the conversation. A number counts as found when it is a value there, rounded as
// the app rounds (a whole number to the nearest one, one decimal to the nearest tenth), or a share there written
// as a percentage. Small whole numbers (up to 12) and years are not checked: they are mostly words ("two skills",
// "top 5") and dates. Also used by the evaluation (scripts/radar-eval.ts). No server imports.

/** A number as written in an answer. */
export type Written = { text: string; value: number; decimals: number; percent: boolean };

// Not inside a word or another number ("B1", "M365", "C#11"); thousands with ’ ' , . or a narrow space.
const NUMBER = /(?<![\p{L}\p{N}.,'’_#])[+\-−]?(\d{1,3}(?:[’',.\u00a0\u202f]\d{3})+(?![.,]?\d)|\d+(?:[.,]\d+)?)(\s?%)?(?![\p{L}\p{N}])/gu;

export function numbersIn(text: string): Written[] {
  const out: Written[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const digits = match[1];
    // "1,234" and "1’234" are thousands; "0,125" and a share such as "12,345%" are decimals.
    const single = /^\d{1,3}[.,]\d{3}$/.test(digits);
    const grouped = /^\d{1,3}(?:[’',.\u00a0\u202f]\d{3})+$/.test(digits) && !(single && (digits.startsWith('0') || Boolean(match[2])));
    const value = grouped ? Number(digits.replace(/[^\d]/g, '')) : Number(digits.replace(',', '.'));
    const decimals = grouped ? 0 : (digits.split(/[.,]/)[1]?.length ?? 0);
    out.push({ text: match[0].trim(), value, decimals, percent: Boolean(match[2]) });
  }
  return out;
}

/** Whether a written number needs a source: not a small whole number and not a year. */
const checked = (number: Written) => number.percent || number.decimals > 0 || (number.value > 12 && !(number.value >= 1990 && number.value <= 2100));

/** Every number in the sources: values, numbers in texts, and shares (0–1) as percentages. */
export function groundsOf(sources: unknown[]): number[] {
  const values = new Set<number>();
  const walk = (value: unknown) => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      values.add(Math.abs(value));
      if (Math.abs(value) < 1 && value !== 0) values.add(Math.abs(value) * 100);
    } else if (typeof value === 'string') for (const number of numbersIn(value)) values.add(number.value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  sources.forEach(walk);
  return [...values];
}

/** The numbers of an answer that are not found in the grounds. */
export function ungroundedNumbers(answer: string, grounds: number[]) {
  return numbersIn(answer).filter(checked).filter(number => {
    const tolerance = (number.decimals === 0 ? 0.5 : 0.05) + 1e-9;
    return !grounds.some(value => Math.abs(number.value - value) <= tolerance);
  }).map(number => number.text);
}

const GERMAN = new Set('der die das und ist sind mit für nicht von den dem ein eine einer auch es gibt stellen stelle sich bei als oder wie werden wird nur mehr am im zu auf aus diese dieser'.split(' '));
const ENGLISH = new Set('the and is are of for with not from a an also jobs job this that as or how be more at on to by these which'.split(' '));

/** The language of an answer, as far as the check needs it: Russian (any Cyrillic text), German, English or other. */
export function languageOf(text: string): 'ru' | 'de' | 'en' | 'other' {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  if (letters && cyrillic / letters > 0.3) return 'ru';
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const german = words.filter(word => GERMAN.has(word)).length + (/[äöüß]/.test(text) ? 1 : 0);
  const english = words.filter(word => ENGLISH.has(word)).length;
  return german > english ? 'de' : english > 0 ? 'en' : 'other';
}

/** The line added to an answer whose numbers could not all be found, in the answer's language. */
export function uncheckedNote(answer: string, numbers: string[]) {
  const list = numbers.slice(0, 4).join(', ');
  switch (languageOf(answer)) {
    case 'ru': return `Проверка: ${numbers.length > 1 ? 'числа' : 'число'} ${list} ${numbers.length > 1 ? 'не найдены' : 'не найдено'} в данных. Сверьте с графиками ниже.`;
    case 'de': return `Prüfung: ${numbers.length > 1 ? 'Die Zahlen' : 'Die Zahl'} ${list} ${numbers.length > 1 ? 'wurden' : 'wurde'} in den Daten nicht gefunden. Bitte mit den Grafiken unten vergleichen.`;
    default: return `Check: ${numbers.length > 1 ? 'the numbers' : 'the number'} ${list} could not be found in the data. Compare with the charts below.`;
  }
}

/** CJK letters in an answer to a question that has none: a model slip, such as "新人" inside a Russian answer. */
export function strayLetters(answer: string, question: string) {
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  if (cjk.test(question)) return [];
  return [...new Set(answer.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) ?? [])];
}
