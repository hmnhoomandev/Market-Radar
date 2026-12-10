// Text normalisation for matching labels, aliases and source tags (docs/mvp-plan.md §4.2).
// Both sides of every comparison go through the same function, so it only has to be consistent, not pretty.

const genderMarks = [
  /\((?:\s*[mwfhdx]\s*\/){1,3}\s*[mwfhdx]\s*\)/gi, // (m/w/d), (w/m), (h/f), (f/h/x)
  /\(\s*all genders\s*\)/gi,
  /\(\s*(?:in|innen)\s*\)/gi, // Informatiker(in)
  /(?<=[a-zäöüéèà])[/:*_]-?(?:in|innen)\b/gi, // Informatiker/in, Informatiker:in, Kund*innen, Kund_innen, Leiter/-in
];
const percentages = /\d{1,3}\s*(?:[-–—]|bis|à|a)?\s*(?:\d{1,3}\s*)?%/gi; // 100%, 80-100 %, 80 bis 100%
const binnenI = /(?<=er)In(nen)?\b/g; // InformatikerIn, MitarbeiterInnen; LinkedIn and PlugIn stay
const separators = /[\s\-–—_./\\,;:()[\]{}"'`´’!?|&]+/g; // + and # stay: C++, C#, F#

export function normalize(text: string) {
  let value = text.normalize('NFC');
  for (const pattern of genderMarks) value = value.replace(pattern, ' ');
  value = value.replace(binnenI, '').replace(percentages, ' ');
  return value
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(separators, ' ')
    .trim();
}
