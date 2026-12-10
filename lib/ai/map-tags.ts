// AI help for tag mapping (plan §4.3, step 2), in two passes:
//   1. expand: English search terms in the style of ESCO labels, so that the local candidate search also
//      finds concepts whose German label looks nothing like the tag ("ICT-Supporter" → "ICT help desk agent");
//   2. choose: the AI picks one candidate per tag or answers that none fits.
// Code checks every answer: each tag answered once, a choice is one of the offered candidates. Only tag labels
// and a few short example phrases are sent, never posting texts.

import type { CandidateConcept } from '../taxonomy/candidates';
import type { OpenRouterClient } from './openrouter';

export const MAP_PROMPT_VERSION = 'map-tags-1';

export type TagItem = { key: string; type: 'JOB' | 'SKILL' | 'JOB_EXPERIENCE'; label: string; examples: string[] };
export type ChoiceItem = TagItem & { candidates: CandidateConcept[] };
export type Choice = { concept_id: string | null; confidence: number };

const context = `You help map tags from x28, a Swiss job-ad portal, to a reference taxonomy: the European ESCO classification of occupations and skills, plus our own catalogues of technologies and of soft skills. Tags are short labels, mostly German, sometimes English or French. JOB tags name the occupation recognised in a job title. SKILL and JOB_EXPERIENCE tags name a skill, a task, a field of knowledge, a technology or a personal quality. Examples are phrases from job ads that x28 tagged this way.`;

const expandSchema = {
  name: 'search_terms',
  schema: {
    type: 'object',
    properties: {
      results: {
        type: 'array',
        items: {
          type: 'object',
          properties: { key: { type: 'string' }, terms: { type: 'array', items: { type: 'string' } } },
          required: ['key', 'terms'],
          additionalProperties: false,
        },
      },
    },
    required: ['results'],
    additionalProperties: false,
  },
};

const chooseSchema = {
  name: 'choices',
  schema: {
    type: 'object',
    properties: {
      results: {
        type: 'array',
        items: {
          type: 'object',
          properties: { key: { type: 'string' }, choice: { type: ['integer', 'null'] }, confidence: { type: 'number' } },
          required: ['key', 'choice', 'confidence'],
          additionalProperties: false,
        },
      },
    },
    required: ['results'],
    additionalProperties: false,
  },
};

const results = (json: unknown) =>
  (json && typeof json === 'object' && Array.isArray((json as { results?: unknown }).results) ? (json as { results: unknown[] }).results : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');

/** Pass 1: one to three English search terms per tag. Tags the answer leaves out get none. */
export async function expandTags(client: OpenRouterClient, items: TagItem[]) {
  const { json } = await client.chat({
    schema: expandSchema,
    messages: [
      { role: 'system', content: `${context}\n\nFor each tag, give 1 to 3 short English search terms in the style of ESCO labels: lower-case nouns or verb phrases such as "software developer", "ICT help desk agent", "provide ICT support", "project management", "work in teams", or the usual name of a technology ("Microsoft Azure", "SAP"). Answer with one result per key.` },
      { role: 'user', content: JSON.stringify(items.map(({ key, type, label, examples }) => ({ key, type, label, examples }))) },
    ],
  });
  const keys = new Set(items.map(item => item.key));
  const terms = new Map<string, string[]>();
  for (const result of results(json)) {
    if (typeof result.key !== 'string' || !keys.has(result.key) || !Array.isArray(result.terms)) continue;
    terms.set(result.key, result.terms.filter((term): term is string => typeof term === 'string' && term.trim() !== '').map(term => term.trim()).slice(0, 3));
  }
  return terms;
}

/** Pass 2: the chosen candidate or null per tag. Answers that break the rules are reported, not used. */
export async function chooseCandidates(client: OpenRouterClient, items: ChoiceItem[]) {
  const { json } = await client.chat({
    schema: chooseSchema,
    messages: [
      { role: 'system', content: `${context}

Each tag comes with numbered candidate concepts. Choose the candidate that means the same as the tag.
- The same meaning in another language is a match: "Software-Entwickler" = "software developer".
- When no candidate means the same, a candidate that is only slightly broader is acceptable ("Java-Entwicklung" → "Java"). A narrower candidate, a merely related one or a different one is not: answer null.
- Skills: for a named technology, product or method, prefer the entry of our technology catalogue; for a personal quality, prefer our soft-skill catalogue.
- JOB tags: choose the occupation that a job with this title is. Swiss vocational titles ("Informatiker EFZ") count as the general occupation. Do not choose an occupation from another field just because the words look alike.
- confidence: your probability from 0 to 1 that your answer, a candidate or null, is right.
Answer with one result per key; choice is the candidate number or null.` },
      { role: 'user', content: JSON.stringify(items.map(({ key, type, label, examples, candidates }) => ({
        key, type, label, examples, candidates: candidates.map((candidate, index) => ({ n: index + 1, label: candidate.label, detail: candidate.detail })),
      }))) },
    ],
  });
  const byKey = new Map(items.map(item => [item.key, item]));
  const choices = new Map<string, Choice>();
  const errors: string[] = [];
  for (const result of results(json)) {
    const item = typeof result.key === 'string' ? byKey.get(result.key) : undefined;
    if (!item) { errors.push(`unknown key ${String(result.key)}`); continue; }
    if (choices.has(item.key)) { errors.push(`${item.key}: answered twice`); continue; }
    const choice = result.choice;
    const confidence = typeof result.confidence === 'number' && Number.isFinite(result.confidence) ? Math.min(1, Math.max(0, result.confidence)) : null;
    if (confidence === null) { errors.push(`${item.key}: no confidence`); continue; }
    if (choice === null) choices.set(item.key, { concept_id: null, confidence });
    else if (typeof choice === 'number' && Number.isInteger(choice) && choice >= 1 && choice <= item.candidates.length) {
      choices.set(item.key, { concept_id: item.candidates[choice - 1].id, confidence });
    } else errors.push(`${item.key}: choice ${JSON.stringify(choice)} is not one of ${item.candidates.length} candidates`);
  }
  for (const item of items) if (!choices.has(item.key) && !errors.some(error => error.startsWith(`${item.key}:`))) errors.push(`${item.key}: no answer`);
  return { choices, errors };
}

/** Runs `task` over batches with limited parallelism; a failed batch is reported and the rest go on. */
export async function inBatches<T, R>(items: T[], size: number, concurrency: number, task: (batch: T[]) => Promise<R>) {
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += size) batches.push(items.slice(start, start + size));
  const outcomes: ({ ok: true; value: R } | { ok: false; error: string; batch: T[] })[] = new Array(batches.length);
  let next = 0;
  async function worker() {
    while (next < batches.length) {
      const index = next++;
      try { outcomes[index] = { ok: true, value: await task(batches[index]) }; } catch (error) {
        outcomes[index] = { ok: false, error: error instanceof Error ? error.message : String(error), batch: batches[index] };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker));
  return outcomes;
}
