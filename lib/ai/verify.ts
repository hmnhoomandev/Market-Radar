// Code checks of an AI enrichment (plan §7, data-model §4 "Valid AI values"): the answer has the expected
// shape, every quote appears in the posting (after normalize()), every id exists in the reference data, and the
// answer agrees with itself. A field or item that fails is dropped and reported; the rest stays usable.

import type { RemoteMode, Requirement, Seniority } from '../domain/vocabulary';
import { seniorities, seniorityGroupOf } from '../domain/vocabulary';
import { normalize } from '../taxonomy/normalize';

export type Quoted<T> = { value: T; quote: string };
export type Enrichment = {
  is_it: Quoted<boolean> | null;
  role_family: Quoted<string> | null;
  /** The finer level the posting asks for, or null for "unknown" (docs/data-pipeline-plan.md §5). */
  seniority: { value: Seniority | null; quote: string | null };
  /** Derived from the level: true for the junior group, false for the others, null for "unknown". */
  entry_level: { value: boolean | null; quote: string | null };
  experience_min_years: Quoted<number> | null;
  education_level: Quoted<string> | null;
  remote: Quoted<RemoteMode> | null;
  text_language: string | null;
  tools: { name: string; requirement: Requirement; quote: string }[];
  languages: { code: string; min_level: string | null; requirement: Requirement; quote: string }[];
  soft_skills: { id: string; quote: string }[];
};
export type Reference = {
  families: ReadonlyMap<string, { is_it: boolean }>;
  softSkills: ReadonlySet<string>;
  education: ReadonlySet<string>;
  languages: ReadonlySet<string>;
};

const REQUIREMENTS = ['required', 'preferred', 'unknown'];
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const REMOTE = ['onsite', 'hybrid', 'remote'];
/** More years than this is not a minimum a posting asks for; it is a misreading. */
const MAX_YEARS = 25;

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

const wordChar = /[\p{L}\p{N}]/u;

/**
 * A matcher for quotes: the normalised quote, or each part of it around "..." or "…", occurs in the posting as
 * whole words, so that "Java" is not found in "JavaScript" nor "SQL" in "NoSQL".
 */
export function quoteMatcher(title: string, body: string) {
  const haystack = normalize(`${title}\n${body}`);
  const occurs = (part: string) => {
    for (let at = haystack.indexOf(part); at >= 0; at = haystack.indexOf(part, at + 1)) {
      if (!wordChar.test(haystack[at - 1] ?? ' ') && !wordChar.test(haystack[at + part.length] ?? ' ')) return true;
    }
    return false;
  };
  return (quote: string | null) => {
    if (!quote) return false;
    const parts = quote.split(/\[?(?:\.\.\.|…)\]?/).map(part => normalize(part)).filter(Boolean);
    return parts.length > 0 && parts.every(part => part.replace(/ /g, '').length >= 2 && occurs(part));
  };
}

/**
 * Checks an answer against the posting. `enrichment` is null when the answer is unusable as a whole (not an
 * object, or a section missing); otherwise it holds every field and item that passed, and `errors` says what
 * was dropped and why.
 */
export function verifyEnrichment(answer: unknown, posting: { title: string; text: string }, reference: Reference) {
  const errors: string[] = [];
  const sections = ['is_it', 'role_family', 'seniority', 'experience_min_years', 'education_level', 'remote', 'text_language', 'tools', 'languages', 'soft_skills'];
  if (!isObject(answer)) return { enrichment: null, errors: ['the answer is not a JSON object'] };
  const missing = sections.filter(section => !(section in answer));
  if (missing.length) return { enrichment: null, errors: [`the answer lacks ${missing.join(', ')}`] };
  const found = quoteMatcher(posting.title, posting.text);
  const quoted = <T>(field: string, value: T | null, quote: unknown): Quoted<T> | null => {
    if (value === null) return null;
    const q = text(quote);
    if (!found(q)) {
      errors.push(`${field}: quote not found in the posting: ${JSON.stringify(quote)}`);
      return null;
    }
    return { value, quote: q! };
  };
  const section = (name: string) => (isObject(answer[name]) ? answer[name] as Raw : {});

  // IT status and role family must exist and agree with each other.
  const isItRaw = section('is_it');
  let isIt = quoted('is_it', typeof isItRaw.value === 'boolean' ? isItRaw.value : null, isItRaw.quote);
  if (typeof isItRaw.value !== 'boolean') errors.push('is_it: no true or false');
  const familyRaw = section('role_family');
  const familyId = text(familyRaw.id);
  let family = familyId && reference.families.has(familyId) ? quoted('role_family', familyId, familyRaw.quote) : null;
  if (familyId && !reference.families.has(familyId)) errors.push(`role_family: unknown family ${familyId}`);
  if (isIt && family && reference.families.get(family.value)!.is_it !== isIt.value) {
    errors.push(`is_it (${isIt.value}) and role_family (${family.value}) contradict each other`);
    isIt = null;
    family = null;
  }

  const levelRaw = section('seniority');
  const levelValue = typeof levelRaw.value === 'string' && (seniorities as readonly string[]).includes(levelRaw.value) ? levelRaw.value as Seniority : null;
  if (levelRaw.value !== 'unknown' && levelValue === null) errors.push(`seniority: unknown value ${JSON.stringify(levelRaw.value)}`);
  const levelQuoted = quoted('seniority', levelValue, levelRaw.quote);
  const seniority = levelQuoted ? { value: levelQuoted.value, quote: levelQuoted.quote } : { value: null, quote: null };
  const entry_level = seniority.value === null ? { value: null, quote: null } : { value: seniorityGroupOf(seniority.value) === 'junior', quote: seniority.quote };

  const experienceRaw = section('experience_min_years');
  const years = typeof experienceRaw.value === 'number' && Number.isFinite(experienceRaw.value) ? experienceRaw.value : null;
  if (years !== null && (years < 0 || years > MAX_YEARS)) errors.push(`experience_min_years: ${years} is out of range`);
  const experience_min_years = years !== null && years >= 0 && years <= MAX_YEARS ? quoted('experience_min_years', years, experienceRaw.quote) : null;

  const educationRaw = section('education_level');
  const educationId = text(educationRaw.id);
  if (educationId && !reference.education.has(educationId)) errors.push(`education_level: unknown level ${educationId}`);
  const education_level = educationId && reference.education.has(educationId) ? quoted('education_level', educationId, educationRaw.quote) : null;

  const remoteRaw = section('remote');
  const remoteValue = text(remoteRaw.value);
  if (remoteValue && !REMOTE.includes(remoteValue)) errors.push(`remote: unknown value ${remoteValue}`);
  const remote = remoteValue && REMOTE.includes(remoteValue) ? quoted('remote', remoteValue as RemoteMode, remoteRaw.quote) : null;

  const languageCode = text(answer.text_language)?.toLowerCase() ?? null;
  const text_language = languageCode && reference.languages.has(languageCode) ? languageCode : null;
  if (languageCode && !text_language) errors.push(`text_language: unknown code ${languageCode}`);

  const items = (name: string) => (Array.isArray(answer[name]) ? (answer[name] as unknown[]).filter(isObject) : []);
  const requirementOf = (value: unknown) => (REQUIREMENTS.includes(value as string) ? value as Requirement : 'unknown');
  const tools = items('tools').flatMap(item => {
    const name = text(item.name);
    const q = text(item.quote);
    if (!name) return [];
    if (!found(q)) { errors.push(`tool ${name}: quote not found in the posting: ${JSON.stringify(item.quote)}`); return []; }
    return [{ name, requirement: requirementOf(item.requirement), quote: q! }];
  });
  const languages = items('languages').flatMap(item => {
    const code = text(item.code)?.toLowerCase() ?? '';
    const q = text(item.quote);
    if (!reference.languages.has(code)) { errors.push(`language: unknown code ${JSON.stringify(item.code)}`); return []; }
    if (!found(q)) { errors.push(`language ${code}: quote not found in the posting: ${JSON.stringify(item.quote)}`); return []; }
    const level = CEFR.includes(item.min_level as string) ? item.min_level as string : null;
    return [{ code, min_level: level, requirement: requirementOf(item.requirement), quote: q! }];
  });
  const soft_skills = items('soft_skills').flatMap(item => {
    const id = text(item.id) ?? '';
    const q = text(item.quote);
    if (!reference.softSkills.has(id)) { errors.push(`soft skill: unknown id ${JSON.stringify(item.id)}`); return []; }
    if (!found(q)) { errors.push(`soft skill ${id}: quote not found in the posting: ${JSON.stringify(item.quote)}`); return []; }
    return [{ id, quote: q! }];
  });

  const enrichment: Enrichment = {
    is_it: isIt, role_family: family, seniority, entry_level, experience_min_years, education_level, remote, text_language, tools, languages, soft_skills,
  };
  return { enrichment, errors };
}
