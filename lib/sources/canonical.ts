// The neutral shape of a posting (docs/data-pipeline-plan.md §3): every connector except x28's own, which keeps its tags,
// turns what a source sends into this, and the generic loader (lib/pipeline/load-generic.ts) reads only this.
// A connector says nothing about meaning: it reshapes, validates and reports what it could not read.

import { createHash } from 'node:crypto';
import { normalize } from '../taxonomy/normalize';
import type { Seniority } from '../domain/vocabulary';

export type CanonicalCompany = {
  /** Our id: `<source>:<CHE number or a slug of the name>`. */
  id: string;
  sourceId: string;
  name: string;
  uid: string | null;
  agencyFlag: boolean;
};

export type CanonicalJob = {
  source: string;
  externalId: string;
  /** `<source>:<externalId>`. */
  id: string;
  title: string;
  url: string | null;
  /** Plain text; it can hold personal data and is cleaned before it is stored. */
  text: string;
  /** ISO timestamps. */
  createdAt: string;
  updatedAt: string | null;
  closedAt: string | null;
  /** A language code as the source gives it; checked later against the posting languages. */
  language: string | null;
  /** The source's own level word as one of our finer labels, or null when it says none. */
  level: Seniority | null;
  company: CanonicalCompany;
  workloadMin: number | null;
  workloadMax: number | null;
  /** True when createdAt is the day the source first saw the posting, because it names no publication date. */
  dateEstimated?: boolean;
  /** Canton codes, in the source's order. */
  cantons: string[];
};

/** What an adapter gives back for a file: the jobs with their raw records, and what it could not read. */
export type Adapted = {
  /** Every record read, in file order. */
  records: number;
  jobs: { job: CanonicalJob; raw: unknown }[];
  /** One line per record that could not be used, with its position. */
  invalid: string[];
  warnings: string[];
};

/** A company's id when the source gives none: the CHE number, otherwise the name without case, accents and punctuation. */
export function companyId(source: string, company: { name: string; uid: string | null }) {
  const uid = company.uid?.replace(/\D/g, '');
  const key = uid && uid.length >= 9 ? uid : normalize(company.name).replace(/ /g, '-');
  return { sourceId: key, id: `${source}:${key}` };
}

/** A stable id for a record that has none: the same address, or the same title, company and date, always gives the same id. */
export function fallbackId(parts: (string | null)[]) {
  return createHash('sha256').update(parts.map(part => part ?? '').join('\u0001')).digest('hex').slice(0, 16);
}

/** A level word, in any of the four languages, as one of our finer labels; null when it is not one. */
export function levelFromWord(word: string | null | undefined): Seniority | null {
  const value = normalize(word ?? '');
  if (!value) return null;
  const has = (...terms: string[]) => terms.some(term => ` ${value} `.includes(` ${term} `) || value.startsWith(term));
  if (has('intern', 'internship', 'praktikum', 'praktikant', 'praktikantin', 'stagiaire', 'stage', 'tirocinio', 'werkstudent')) return 'intern';
  if (has('apprentice', 'lehrling', 'lernende', 'lernender', 'lehrstelle', 'apprenti', 'apprentie', 'apprendista')) return 'apprentice';
  if (has('trainee')) return 'trainee';
  if (has('assistant', 'assistent', 'assistentin', 'assistante')) return 'assistant';
  if (has('junior', 'entry', 'entry level', 'berufseinsteiger', 'einsteiger', 'debutant', 'debutante')) return 'junior';
  if (has('lead', 'head', 'principal', 'staff', 'leiter', 'leiterin', 'chef', 'responsable')) return 'lead';
  if (has('senior', 'sr', 'erfahren', 'confirme', 'esperto')) return 'senior';
  if (has('mid', 'middle', 'intermediate', 'professional', 'regular', 'medior')) return 'mid';
  return null;
}
