// Personal data in posting texts (plan §6, docs/data-model.md §6): e-mail addresses and phone numbers are
// replaced before the text is stored as text_clean and before any AI call. Contact names are not extracted;
// text_clean stays private (staff only). Erring on the side of removing too much is fine.

// name@firma.ch, name (at) firma.ch, and the typo name@firma .ch.
const email = /[\p{L}\p{N}._%+-]+(?:@|\s?[([{]at[)\]}]\s?)[\p{L}\p{N}-]+(?:\s?\.[\p{L}\p{N}-]+)*\s?\.\p{L}{2,}/giu;

// International: +41 44 123 45 67, 0041 44 123 45 67, +41 (0)44 123 45 67, +41/ 44-1234567, +1 (555) 123-4567.
// A leading + is a strong enough signal to accept short or oddly grouped numbers, even right after a word.
const international = String.raw`(?<![\p{N}+])(?:\+|\b00)[1-9]\d{0,2}[ \t ./-]{0,2}(?:\(0\)[ \t ./-]?)?\(?\d{1,4}\)?(?:[ \t ./-]?\d){4,10}`;
// Swiss national numbers always have ten digits: 044 123 45 67, 079/123 45 67, 0800 800 800, 044-123-45-67.
// Dots are not separators here, so dates such as 01.12.2025 stay; slashed dates have too few digits to match.
const national = String.raw`(?<![\p{L}\p{N}+])(?:\(?0\d{2}\)?(?:[ \t /-]?\d){7}|\(?0\d{3}\)?(?:[ \t /-]?\d){6})`;
const phone = new RegExp(String.raw`(?:${international}|${national})(?!\d)`, 'gu');

export type CleanText = { text: string; emails: number; phones: number };

export function stripPii(text: string): CleanText {
  let emails = 0;
  let phones = 0;
  const clean = text
    .replace(email, () => { emails++; return '[EMAIL]'; })
    .replace(phone, () => { phones++; return '[PHONE]'; });
  return { text: clean, emails, phones };
}
