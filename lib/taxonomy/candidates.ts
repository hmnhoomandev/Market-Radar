// Candidate concepts for a source term that has no exact or alias match (plan §4.3, step 2). The index is
// local: it covers ESCO labels and our catalogues in German and English, so it needs no API calls and also
// finds technology and soft-skill entries, which ESCO's own search does not know. Matching uses character
// trigrams of the term without spaces (German compounds: "Software-Entwickler" ~ "Softwareentwickler"), shared
// words weighted by rarity after light stemming ("solve problems" ~ "problem solving"; "engineer" counts little,
// "ICT" and "system" more), and exact matches of single words and word pairs ("C# programmieren" → "C#").

import type { Connection } from '../data/db';
import { normalize } from './normalize';

export type CandidateType = 'occupation' | 'skill';
export type CandidateConcept = { id: string; label: string; detail: string };
export type Candidate = CandidateConcept & { score: number; matched: string };

const stopwords = new Set(['und', 'oder', 'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einer', 'für', 'fur', 'von',
  'mit', 'im', 'in', 'zu', 'zur', 'zum', 'auf', 'an', 'am', 'bei', 'als', 'the', 'and', 'of', 'for', 'to', 'with', 'a', 'an',
  'et', 'de', 'la', 'le', 'les', 'du', 'des', 'e', 'il', 'di', 'per']);

const compact = (norm: string) => norm.replace(/ /g, '');
const suffixes = ['ungen', 'ment', 'ing', 'ung', 'ers', 'er', 'en', 'es', 'e', 's'];
/** A crude German and English stem: one common ending removed, at least three letters kept. */
export function stem(word: string) {
  for (const suffix of suffixes) if (word.endsWith(suffix) && word.length - suffix.length >= 3) return word.slice(0, -suffix.length);
  return word;
}
const stems = (norm: string) => [...new Set(norm.split(' ').filter(word => word.length > 1 && !stopwords.has(word)).map(stem))];
function trigrams(norm: string) {
  const padded = `$${compact(norm)}$`;
  const grams = new Set<string>();
  for (let index = 0; index + 3 <= padded.length; index++) grams.add(padded.slice(index, index + 3));
  return [...grams];
}

export class CandidateIndex {
  private readonly strings: string[] = [];
  private readonly sizes: number[] = [];
  private readonly conceptsOf: string[][] = [];
  private readonly byString = new Map<string, number>();
  private readonly postings = new Map<string, number[]>();
  private readonly wordPostings = new Map<string, number[]>();
  private readonly wordsOf: string[][] = [];
  private wordWeights: number[] = [];

  constructor(private readonly concepts: ReadonlyMap<string, CandidateConcept>, aliases: { alias_norm: string; concept_id: string }[]) {
    for (const { alias_norm, concept_id } of aliases) {
      if (!alias_norm || !concepts.has(concept_id)) continue;
      let index = this.byString.get(alias_norm);
      if (index === undefined) {
        index = this.strings.length;
        this.byString.set(alias_norm, index);
        this.strings.push(alias_norm);
        this.conceptsOf.push([]);
        const grams = trigrams(alias_norm);
        this.sizes.push(grams.length);
        for (const gram of grams) {
          if (!this.postings.has(gram)) this.postings.set(gram, []);
          this.postings.get(gram)!.push(index);
        }
        const words = stems(alias_norm);
        this.wordsOf.push(words);
        for (const word of words) {
          if (!this.wordPostings.has(word)) this.wordPostings.set(word, []);
          this.wordPostings.get(word)!.push(index);
        }
      }
      if (!this.conceptsOf[index].includes(concept_id)) this.conceptsOf[index].push(concept_id);
    }
    this.wordWeights = this.wordsOf.map(words => words.reduce((sum, word) => sum + this.weight(word), 0));
  }

  /** Inverse document frequency: rare words weigh more; a word no spelling has weighs most. */
  private weight(word: string) {
    return Math.log(1 + this.strings.length / (this.wordPostings.get(word)?.length ?? 1));
  }

  get size() { return this.strings.length; }

  concept(id: string) { return this.concepts.get(id); }

  /** Up to `limit` concepts, best first. Each concept appears once, with its best-matching spelling. */
  search(term: string, limit = 10): Candidate[] {
    const norm = normalize(term.replace(/\([^)]*\)/g, ' ')) || normalize(term);
    const best = new Map<string, { score: number; matched: string }>();
    const offer = (index: number, score: number) => {
      for (const id of this.conceptsOf[index]) {
        const known = best.get(id);
        if (!known || score > known.score) best.set(id, { score, matched: this.strings[index] });
      }
    };

    // Character trigrams (Dice coefficient).
    const grams = trigrams(norm);
    const shared = new Map<number, number>();
    for (const gram of grams) for (const index of this.postings.get(gram) ?? []) shared.set(index, (shared.get(index) ?? 0) + 1);
    for (const [index, count] of shared) {
      const dice = (2 * count) / (grams.length + this.sizes[index]);
      if (dice >= 0.3) offer(index, dice);
    }

    // Shared words, weighted by rarity (a Dice coefficient over word weights).
    const termWords = stems(norm);
    const termWeight = termWords.reduce((sum, word) => sum + this.weight(word), 0);
    const overlap = new Map<number, number>();
    for (const word of termWords) {
      const postings = this.wordPostings.get(word) ?? [];
      if (postings.length > 5000) continue;
      for (const index of postings) overlap.set(index, (overlap.get(index) ?? 0) + this.weight(word));
    }
    for (const [index, shared] of overlap) {
      const score = (2 * shared) / (termWeight + this.wordWeights[index]);
      if (score >= 0.4) offer(index, score);
    }

    // Whole words and word pairs, for terms that wrap a known name in other words.
    const words = norm.split(' ').filter(word => word.length > 1 && !stopwords.has(word));
    const phrases = [...words, ...words.slice(1).map((word, index) => `${words[index]} ${word}`)];
    for (const phrase of phrases) {
      const index = this.byString.get(phrase);
      if (index !== undefined) offer(index, phrase.includes(' ') ? 0.9 : 0.8);
    }

    return [...best]
      .sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([id, { score, matched }]) => ({ ...this.concepts.get(id)!, score: Math.round(score * 1000) / 1000, matched }));
  }
}

/** Builds the index for occupations or for skills (without spoken languages), from German and English spellings. */
export async function buildCandidateIndex(db: Connection, type: CandidateType) {
  const concepts = new Map<string, CandidateConcept>();
  if (type === 'occupation') {
    const rows = (await db.query<{ id: string; label_en: string; de: string | null; isco_code: string | null; family: string | null }>(
      `SELECT o.id, o.label_en, o.labels->>'de' AS de, o.isco_code, c.label_en AS family
       FROM radar_occupations o
       LEFT JOIN radar_occupation_families f ON f.occupation_id = o.id
       LEFT JOIN radar_role_family_catalog c ON c.id = f.family_id`)).rows;
    for (const row of rows) {
      concepts.set(row.id, {
        id: row.id,
        label: row.de && row.de !== row.label_en ? `${row.label_en} (de: ${row.de})` : row.label_en,
        detail: `ESCO occupation, ISCO ${row.isco_code ?? '?'}, role family ${row.family ?? 'Non-IT'}`,
      });
    }
  } else {
    const rows = (await db.query<{ id: string; label_en: string; de: string | null; origin: string; kind: string; level: string | null;
      skill_type: string | null; parent: string | null }>(
      `SELECT s.id, s.label_en, s.labels->>'de' AS de, s.origin, s.kind, s.level, s.skill_type, p.label_en AS parent
       FROM radar_skills s LEFT JOIN radar_skills p ON p.id = s.parent_id
       WHERE s.canonical_id IS NULL AND s.kind <> 'language'`)).rows;
    for (const row of rows) {
      const detail = row.id.startsWith('tech:') ? `our technology catalogue, ${row.level}${row.parent ? ` in ${row.parent}` : ''}`
        : row.id.startsWith('soft:') ? 'our soft-skill catalogue'
          : `ESCO ${row.kind} skill${row.skill_type ? ` (${row.skill_type})` : ''}`;
      concepts.set(row.id, { id: row.id, label: row.de && row.de !== row.label_en ? `${row.label_en} (de: ${row.de})` : row.label_en, detail });
    }
  }
  // Spellings of ESCO skills that a catalogue entry covers count for the catalogue entry.
  const aliases = (await db.query<{ alias_norm: string; concept_id: string }>(
    type === 'occupation'
      ? `SELECT alias_norm, concept_id FROM radar_aliases
         WHERE concept_type = 'occupation' AND (lang IS NULL OR lang IN ('de', 'en', 'und'))`
      : `SELECT a.alias_norm, coalesce(s.canonical_id, s.id) AS concept_id
         FROM radar_aliases a JOIN radar_skills s ON s.id = a.concept_id
         WHERE a.concept_type = 'skill' AND (a.lang IS NULL OR a.lang IN ('de', 'en', 'und'))`)).rows;
  return new CandidateIndex(concepts, aliases);
}
