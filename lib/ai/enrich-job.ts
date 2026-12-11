// AI enrichment of one posting (plan §7, step 6): the prompt and the JSON schema. The model reads the title and
// the PII-stripped text and answers every field with a verbatim quote; lib/ai/verify.ts checks the answer. The
// model does not see x28's values, so that agreement with x28 means something (data-model §8).

import { seniorities } from '../domain/vocabulary';
import type { ChatMessage, OpenRouterClient } from './openrouter';

export const ENRICH_PROMPT_VERSION = 'enrich-2';

export type EnrichContext = {
  families: { id: string; label: string; description: string }[];
  softSkills: { id: string; label: string; label_de: string }[];
  education: { id: string; label: string }[];
};
export type Posting = { title: string; text: string };

const requirement = { type: 'string', enum: ['required', 'preferred', 'unknown'] };
const nullableString = { type: ['string', 'null'] };
// anyOf rather than a type list: Anthropic's validator refuses an enum under type ['string', 'null'].
const nullableEnum = (values: string[]) => ({ anyOf: [{ type: 'string', enum: values }, { type: 'null' }] });

/** Strict JSON schema: every property required, nulls where a fact may be missing, ids as enums. */
export function enrichSchema(context: EnrichContext) {
  const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const list = (properties: Record<string, unknown>) => ({ type: 'array', items: object(properties) });
  return {
    name: 'job_facts',
    schema: object({
      is_it: object({ value: { type: 'boolean' }, quote: { type: 'string' } }),
      role_family: object({ id: { type: 'string', enum: context.families.map(family => family.id) }, quote: { type: 'string' } }),
      seniority: object({ value: { type: 'string', enum: [...seniorities, 'unknown'] }, quote: nullableString }),
      experience_min_years: object({ value: { type: ['number', 'null'] }, quote: nullableString }),
      education_level: object({ id: nullableEnum(context.education.map(level => level.id)), quote: nullableString }),
      remote: object({ value: nullableEnum(['onsite', 'hybrid', 'remote']), quote: nullableString }),
      text_language: { type: 'string' },
      tools: list({ name: { type: 'string' }, requirement, quote: { type: 'string' } }),
      languages: list({
        code: { type: 'string' }, min_level: nullableEnum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']), requirement, quote: { type: 'string' },
      }),
      soft_skills: list({ id: { type: 'string', enum: context.softSkills.map(skill => skill.id) }, quote: { type: 'string' } }),
    }),
  };
}

export function systemPrompt(context: EnrichContext) {
  return `You read Swiss job postings (German, French, Italian or English) and extract facts for a dashboard about the IT job market. E-mail addresses and phone numbers in the text are replaced by [EMAIL] and [PHONE].

Rules for every field:
- A quote is copied character for character from the title or the text: one short span of about 3 to 15 words that states the fact. Do not translate, abridge, join separate passages or correct anything.
- Report only what the posting states. When it says nothing, answer null, "unknown" or an empty list.

Fields:
- is_it: is the job itself an IT job? IT jobs develop, run, support, secure, test or analyse IT systems, software or data, or have consulting, managing or selling IT as their main task. A job that only uses IT tools (a clerk working with Excel), or a non-IT job at an IT company, is not IT. Quote the title or the main task.
- role_family: one id from the role families below. Non-IT jobs take rf:non-it. IT jobs that fit no specific family take rf:other-it. Quote what decided it.
- seniority: the level the posting is for. intern = an internship (Praktikum, stage). apprentice = an apprenticeship place offered (Lehrstelle, Lehre als ..., apprentissage). trainee = a trainee programme. assistant = a job called assistant that needs no experience. junior = junior, graduate, entry level, career changer (Quereinsteiger), apprenticeship graduate (Lehrabgänger), or at most 1 year of experience asked. mid = a regular professional role that asks for about 2 to 5 years of experience or says it is for professionals, with no junior or senior wording. senior = senior, expert, or more than 5 years of experience asked. lead = lead, head of, principal, or managing a team. "unknown" with quote null when nothing in the posting points to a level.
- experience_min_years: the minimum years of professional experience asked for. "erste Erfahrung" / "first experience" = 1; "mehrjährige" / "several years" / "plusieurs années" = 3; "langjährige" / "extensive" = 5; a range takes its minimum. null when not stated.
- education_level: the lowest qualification the posting accepts. none only when it says explicitly that no qualification is needed; eba = federal VET certificate (Attest); efz = apprenticeship (Lehre, EFZ, CFC, AFC); hf = higher professional education, federal certificate or diploma; bachelor = degree from a university or university of applied sciences; master = master or doctorate. "Lehre oder Studium" gives efz. null when not stated.
- remote: "remote" when the job is fully remote; "hybrid" when home office or remote work is possible part of the time; "onsite" only when the posting says the work is on site without home office. null when not stated.
- text_language: the ISO 639-1 code of the language the text is written in.
- tools: every concrete technology the job requires or prefers: programming languages, frameworks, databases, products, platforms, operating systems, software tools, technical methods (Scrum, ITIL) and IT certifications. name: as written in the posting, one technology per item ("MS SQL und Oracle" gives two items). Not tools: spoken languages, personal qualities, degrees, broad fields such as "Informatik" or "IT".
- languages: spoken languages the job asks for. code: ISO 639-1. min_level: the CEFR level stated, otherwise from the wording: Muttersprache / native = C2; verhandlungssicher / fliessend / sehr gute / fluent = C1; gute / good = B2; Grundkenntnisse / basic = A2; null when the posting gives no level.
- requirement (tools and languages): required when the posting demands it; preferred for "von Vorteil", "wünschenswert", "nice to have", "un atout", "a plus"; unknown when it does not say.
- soft_skills: personal qualities the posting asks for, as ids from the soft-skill list below.

Role families:
${context.families.map(family => `${family.id}: ${family.label}. ${family.description}`).join('\n')}

Soft skills:
${context.softSkills.map(skill => `${skill.id}: ${skill.label} (${skill.label_de})`).join('\n')}

Education levels:
${context.education.map(level => `${level.id}: ${level.label}`).join('\n')}`;
}

export function enrichMessages(context: EnrichContext, posting: Posting): ChatMessage[] {
  return [
    { role: 'system', content: systemPrompt(context) },
    { role: 'user', content: `Title: ${posting.title}\n\nText:\n${posting.text}` },
  ];
}

/** One call; `problems` from a first attempt are sent back so that the model can correct them. */
export async function askEnrichment(client: OpenRouterClient, context: EnrichContext, posting: Posting, previous?: { answer: unknown; problems: string[] }) {
  const messages = enrichMessages(context, posting);
  if (previous) {
    messages.push({ role: 'assistant', content: JSON.stringify(previous.answer) });
    messages.push({ role: 'user', content: `Your answer has these problems:\n- ${previous.problems.join('\n- ')}\nAnswer again in full. Copy every quote character for character from the posting, or leave the item out.` });
  }
  return client.chat({ messages, schema: enrichSchema(context), maxTokens: 4000 });
}
