// The language of a question, guessed from its letters and its most common words, so that AI Radar can be told
// plainly which language to answer in (docs/radar-plan.md E15). The model was told "the language of the user's
// last message" and still slipped into English after many English tool results now and then. Null when the
// guess is not clear: the prompt then keeps its general rule.

/** Short, frequent words that belong to one of the languages only (no "in", "die" or "la", which several share). */
const WORDS: Record<string, string[]> = {
  English: ['the', 'which', 'what', 'how', 'many', 'much', 'are', 'is', 'where', 'who', 'with', 'most', 'do', 'does', 'should', 'can', 'have', 'has',
    'open', 'beginners', 'learn', 'skills', 'there', 'and', 'of', 'me', 'about', 'tell', 'this', 'selection', 'market', 'growing', 'employers', 'hire'],
  German: ['der', 'das', 'und', 'ist', 'sind', 'welche', 'welcher', 'welches', 'wie', 'viele', 'was', 'wo', 'gibt', 'für', 'mit', 'nicht', 'ich',
    'im', 'den', 'dem', 'ein', 'eine', 'einen', 'am', 'zu', 'auf', 'von', 'bei', 'sollte', 'kann', 'haben', 'hat', 'mehr', 'meisten', 'häufigsten',
    'stellen', 'arbeitgeber', 'einsteiger', 'lernen', 'erzähl', 'erzähle', 'mir', 'über', 'diese', 'auswahl', 'markt', 'wachsen', 'stellt'],
  French: ['le', 'les', 'des', 'du', 'est', 'sont', 'quels', 'quelles', 'quel', 'quelle', 'combien', 'où', 'qui', 'pour', 'avec', 'dans', 'une',
    'et', 'emplois', 'postes', 'offres', 'apprendre', 'débutants', 'parle', 'parlez', 'moi', 'cette', 'sélection', 'marché', 'employeurs', 'embauchent'],
  Italian: ['il', 'lo', 'gli', 'di', 'che', 'sono', 'quali', 'quale', 'quanti', 'quante', 'dove', 'per', 'con', 'nel', 'nella', 'uno', 'lavori',
    'offerte', 'posti', 'imparare', 'principianti', 'chi', 'parlami', 'raccontami', 'questa', 'selezione', 'mercato', 'del', 'lavoro', 'datori',
    'assumono', 'cosa'],
};

/** Letters that belong to one language among these (Cyrillic and other scripts are told apart first). */
const LETTERS: Record<string, RegExp> = { German: /[äöüß]/, French: /[éèêëçœ]/, Italian: /[òìù]/ };

export function questionLanguage(text: string): string | null {
  if (/[ґєії]/i.test(text)) return 'Ukrainian';
  if (/[\u0400-\u04ff]/.test(text)) return 'Russian';
  if (/[پچژگ]/.test(text)) return 'Persian';
  if (/[\u0600-\u06ff]/.test(text)) return 'Arabic';
  if (/[\u1200-\u137f]/.test(text)) return null; // Ethiopic script: Tigrinya or Amharic, not told apart here
  const words = text.toLocaleLowerCase().match(/[\p{L}]+/gu) ?? [];
  const scores = Object.entries(WORDS).map(([language, list]) => ({
    language,
    score: words.filter(word => list.includes(word)).length + (LETTERS[language]?.test(text.toLocaleLowerCase()) ? 1 : 0),
  })).sort((a, b) => b.score - a.score);
  const [first, second] = scores;
  return first.score >= 2 && first.score > second.score ? first.language : null;
}
