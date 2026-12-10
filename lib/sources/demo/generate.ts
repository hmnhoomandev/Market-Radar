// The demo dataset generator (docs/restructure-plan.md R4). A pure function of the options: the same seed and
// as-of date give the same postings. Distributions come from ./profiles and are invented; nothing is read from
// x28. The output has the shape of our star schema, so the dashboard reads it with the same queries.

import { escoId } from '../../domain/ids';
import { qualityFlags, zurichDate } from '../../pipeline/rules/flags';
import {
  AGENCY_SHARE, DEMO_JOBS, DEMO_SEED, DEMO_SOURCE, HOME_CANTON, NO_LOCATION, PREFERRED_LANGUAGE, REQUIRED_SKILL, SECOND_CANTON, UNCLEAR,
  beginnerSoft, beginnerYears, cantonWeights, cities, employers, experienceYears, families, languageSets, levels, monthWeights, occupations,
  postingLanguages, regionOf, softSkills, words, workloads, type FamilyProfile, type PostingLanguage, type Weighted,
} from './profiles';

export type DemoOptions = { asOf: string; jobs?: number; seed?: number; skillLabels?: ReadonlyMap<string, string> };
type Requirement = 'required' | 'preferred';

export type DemoCompany = { id: string; source: string; source_company_id: string; name: string; is_agency: boolean; agency_reason: string | null; size_class: string };
export type DemoJob = {
  id: string; source: string; external_id: string; title: string; created_at: string; first_seen: string; last_seen: string;
  company_id: string; occupation_id: string | null; role_family_id: string; is_it: boolean; is_entry_level: boolean | null;
  posting_language: PostingLanguage; workload_min: number | null; workload_max: number | null; remote: string | null;
  experience_min_years: number | null; education_level_id: string | null; via_agency: boolean; agency_reason: string | null;
  quality_flags: string[]; text_clean: string;
};
export type DemoLocation = { job_id: string; canton: string; n_locations: number; is_primary: boolean };
export type DemoSkill = { job_id: string; skill_id: string; requirement: Requirement; evidence: string | null };
export type DemoLanguage = { job_id: string; language: string; min_level: string | null; requirement: Requirement; evidence: string };
export type DemoField = { job_id: string; field: string; ai_value: unknown; ai_evidence: string | null };
export type DemoData = {
  asOf: string;
  occupations: { id: string; uri: string; label_en: string }[];
  companies: DemoCompany[];
  jobs: DemoJob[];
  locations: DemoLocation[];
  hardSkills: DemoSkill[];
  softSkills: DemoSkill[];
  languages: DemoLanguage[];
  fields: DemoField[];
};

/** mulberry32: a small seeded generator, so the demo is reproducible without a dependency. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const monthStart = (asOf: string, back: number) => {
  const date = new Date(Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)) - 1 - back, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() };
};
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const list = (items: string[], and: string) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items.at(-1)}`);
const workloadText = (range: readonly [number, number]) => (range[0] === range[1] ? `${range[0]}%` : `${range[0]}–${range[1]}%`);

export function generateDemo(options: DemoOptions): DemoData {
  const random = seeded(options.seed ?? DEMO_SEED);
  const total = options.jobs ?? DEMO_JOBS;
  const asOf = options.asOf;
  const label = (id: string) => options.skillLabels?.get(`tech:${id}`) ?? id;
  const chance = (probability: number) => random() < probability;
  const pick = <T>(items: Weighted<T>): T => {
    const sum = items.reduce((total, [, weight]) => total + weight, 0);
    let roll = random() * sum;
    for (const [item, weight] of items) if ((roll -= weight) < 0) return item;
    return items[items.length - 1][0];
  };
  const from = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];

  const companies: DemoCompany[] = employers.map((employer, index) => {
    const key = `c${String(index + 1).padStart(2, '0')}`;
    return {
      id: `${DEMO_SOURCE}:${key}`, source: DEMO_SOURCE, source_company_id: key, name: employer.name, is_agency: Boolean(employer.agency),
      agency_reason: employer.agency ? 'agency_list' : null, size_class: employer.size,
    };
  });
  const companyOf = new Map(employers.map((employer, index) => [employer, companies[index]]));
  const agencies = employers.filter(employer => employer.agency);
  const direct = employers.filter(employer => !employer.agency);

  const asOfDay = Number(asOf.slice(8, 10));
  const current = monthStart(asOf, 0);
  const months: Weighted<number> = monthWeights.map((weight, back) =>
    [back, back === 0 ? weight * asOfDay / daysIn(current.year, current.month) : weight] as const);
  const familyIds = Object.keys(families);
  const familyWeights = (back: number): Weighted<string> => familyIds.map(id => {
    const trend = families[id].trend ?? [1, 1, 1];
    return [id, families[id].weight * (back <= 3 ? trend[0] : back <= 6 ? trend[1] : trend[2])] as const;
  });
  const used = new Set<string>();

  const data: DemoData = { asOf, occupations: [], companies, jobs: [], locations: [], hardSkills: [], softSkills: [], languages: [], fields: [] };
  for (let index = 0; index < total; index++) {
    const id = `${DEMO_SOURCE}:${String(index + 1).padStart(4, '0')}`;
    const back = pick(months);
    const familyId = pick(familyWeights(back));
    const family: FamilyProfile = families[familyId];

    const { year, month } = monthStart(asOf, back);
    const lastDay = back === 0 ? asOfDay : daysIn(year, month);
    const created = new Date(Date.UTC(year, month, 1 + Math.floor(random() * lastDay), 6 + Math.floor(random() * 9), Math.floor(random() * 60)));
    const createdDate = zurichDate(created);

    const cantons: string[] = [];
    if (!chance(NO_LOCATION)) {
      cantons.push(pick(cantonWeights));
      if (chance(SECOND_CANTON)) {
        const second = pick(cantonWeights);
        if (second !== cantons[0]) cantons.push(second);
      }
    }
    const viaAgency = chance(AGENCY_SHARE);
    const local = direct.filter(employer => employer.canton === cantons[0]);
    const employer = viaAgency ? pick(agencies.map(agency => [agency, agency.weight] as const))
      : local.length && chance(HOME_CANTON) ? pick(local.map(item => [item, item.weight] as const))
        : pick(direct.map(item => [item, item.weight] as const));
    const company = companyOf.get(employer)!;
    const region = regionOf(cantons[0] ?? employer.canton);
    const language = pick(postingLanguages[region]);
    const textLanguage = language;

    const entryRoll = random();
    const entry = entryRoll < family.entry ? true : entryRoll < family.entry + UNCLEAR ? null : false;
    const years = entry === true ? pick(beginnerYears) : entry === null ? pick<number | null>([[null, 60], [2, 25], [3, 15]]) : pick(experienceYears);
    let education = pick(family.education);
    if (entry === true && education === 'master') education = 'bachelor';
    const remote = pick(family.remote);
    const workload = pick(workloads);
    const occupationKey = pick(family.occupations);
    const occupation = occupationKey ? occupations[occupationKey] : null;
    const occupationId = occupation ? escoId(occupation.uri) : null;
    if (occupation && occupationId && !used.has(occupationId)) {
      used.add(occupationId);
      data.occupations.push({ id: occupationId, uri: occupation.uri, label_en: occupation.label });
    }

    const titleLanguage = language === 'it' ? 'en' : language;
    let title = from(family.titles[titleLanguage]);
    if (entry === true && chance(0.3)) title = `Junior ${title}`;
    else if (entry === false && (years ?? 0) >= 5 && chance(0.4)) title = `Senior ${title}`;
    if (workload && chance(0.5)) title = `${title} (${workloadText(workload)})`;

    // Hard skills: each with its own probability, at least two per job.
    const named = Object.entries(family.skills).filter(([, probability]) => chance(probability)).map(([skill]) => skill);
    for (const [skill] of Object.entries(family.skills).sort((a, b) => b[1] - a[1])) {
      if (named.length >= 2) break;
      if (!named.includes(skill)) named.push(skill);
    }
    const skills = named.map(skill => ({ skill, requirement: (chance(REQUIRED_SKILL) ? 'required' : 'preferred') as Requirement }));

    // Soft skills: base probability plus the family's and beginners' additions, at most five.
    const soft = Object.keys({ ...softSkills, ...family.soft, ...(entry ? beginnerSoft : {}) }).filter(skill =>
      chance(Math.min(0.9, (softSkills[skill] ?? 0) + (family.soft?.[skill] ?? 0) + (entry ? beginnerSoft[skill] ?? 0 : 0))));
    while (soft.length > 5) soft.splice(Math.floor(random() * soft.length), 1);

    // Languages: a required combination for the region, sometimes one more as an advantage.
    const set = pick(languageSets[region]);
    const required = set === 'none' ? [] : set.split('+');
    const names = words.language[textLanguage];
    const spoken = required.map(code => {
      const level = pick(levels[code]);
      return { code, level, requirement: 'required' as Requirement, phrase: level ? `${names[code as PostingLanguage]} (${level})` : names[code as PostingLanguage] };
    });
    if (chance(PREFERRED_LANGUAGE)) {
      const extra = ['en', region === 'fr' ? 'de' : 'fr', 'it'].find(code => !required.includes(code));
      if (extra) spoken.push({ code: extra, level: null, requirement: 'preferred', phrase: names[extra as PostingLanguage] });
    }

    // The posting text, in the posting language; the evidence quotes are phrases of it.
    const city = cantons[0] ? cities[cantons[0]] : null;
    const sentences = text(textLanguage, {
      company: company.name, title, city, workload, remote, entry, years,
      education: education && education !== 'none' ? words.education[textLanguage][education] : null, noEducation: education === 'none',
      required: skills.filter(skill => skill.requirement === 'required').map(skill => label(skill.skill)),
      preferred: skills.filter(skill => skill.requirement === 'preferred').map(skill => label(skill.skill)),
      languages: spoken.filter(item => item.requirement === 'required').map(item => item.phrase),
      extraLanguage: spoken.find(item => item.requirement === 'preferred')?.phrase ?? null,
    });

    data.jobs.push({
      id, source: DEMO_SOURCE, external_id: String(index + 1).padStart(4, '0'), title, created_at: created.toISOString(),
      first_seen: createdDate, last_seen: asOf, company_id: company.id, occupation_id: occupationId, role_family_id: `rf:${familyId}`,
      is_it: true, is_entry_level: entry, posting_language: language, workload_min: workload?.[0] ?? null, workload_max: workload?.[1] ?? null,
      remote, experience_min_years: years, education_level_id: education, via_agency: viaAgency, agency_reason: viaAgency ? 'agency_list' : null,
      quality_flags: qualityFlags({ createdAt: created, cantons: cantons.length, postingLanguage: language }, asOf),
      text_clean: sentences.all.join(' '),
    });
    cantons.forEach((canton, position) => data.locations.push({ job_id: id, canton, n_locations: 1, is_primary: position === 0 }));
    for (const skill of skills) data.hardSkills.push({ job_id: id, skill_id: `tech:${skill.skill}`, requirement: skill.requirement, evidence: label(skill.skill) });
    for (const skill of soft) data.softSkills.push({ job_id: id, skill_id: `soft:${skill}`, requirement: 'required', evidence: null });
    for (const item of spoken) data.languages.push({ job_id: id, language: item.code, min_level: item.level, requirement: item.requirement, evidence: item.phrase });
    const field = (name: string, value: unknown, evidence: string | null) => data.fields.push({ job_id: id, field: name, ai_value: value, ai_evidence: evidence });
    field('is_it', true, title);
    field('role_family', `rf:${familyId}`, title);
    field('occupation', occupationId, occupationId ? title : null);
    field('entry_level', entry, entry === null ? null : sentences.experience ?? sentences.entry);
    field('experience_min_years', years, years === null ? null : sentences.experience);
    field('education_level', education, education ? sentences.education : null);
    field('remote', remote, remote ? sentences.remote : null);
    field('posting_language', language, null);
  }
  return data;
}

type TextInput = {
  company: string; title: string; city: string | null; workload: readonly [number, number] | null; remote: string | null;
  entry: boolean | null; years: number | null; education: string | null; noEducation: boolean;
  required: string[]; preferred: string[]; languages: string[]; extraLanguage: string | null;
};
type Sentences = { all: string[]; entry: string | null; experience: string | null; education: string | null; remote: string | null };

/** A short posting in de, fr, it or en. Each sentence that backs a field is returned on its own as evidence. */
function text(language: PostingLanguage, input: TextInput): Sentences {
  const t = {
    de: {
      intro: `${input.company} sucht eine/n ${input.title}${input.city ? ` in ${input.city}` : ''}.`, workload: 'Pensum:', and: 'und',
      remote: { hybrid: 'Homeoffice ist teilweise möglich.', remote: 'Die Stelle ist vollständig remote.', onsite: 'Sie arbeiten vor Ort.' },
      entry: 'Berufseinsteigende sind herzlich willkommen.', none: 'Berufserfahrung ist nicht erforderlich.',
      years: (n: number) => `Sie bringen mindestens ${n} ${n === 1 ? 'Jahr' : 'Jahre'} Berufserfahrung mit.`,
      education: (value: string) => `Sie haben ${value} abgeschlossen.`, noEducation: 'Eine formale Ausbildung ist nicht erforderlich.',
      skills: (value: string) => `Sie kennen sich aus mit ${value}.`, plus: (value: string) => `Von Vorteil: ${value}.`,
      speak: (value: string) => `Sie sprechen ${value}.`, extra: (value: string) => `${value} ist ein Plus.`,
    },
    fr: {
      intro: `${input.company} recherche un·e ${input.title}${input.city ? ` à ${input.city}` : ''}.`, workload: "Taux d'activité :", and: 'et',
      remote: { hybrid: 'Télétravail partiel possible.', remote: 'Poste entièrement à distance.', onsite: 'Travail sur site.' },
      entry: 'Les jeunes diplômé·e·s sont les bienvenu·e·s.', none: "Aucune expérience n'est requise.",
      years: (n: number) => `Vous avez au moins ${n} ${n === 1 ? 'an' : 'ans'} d'expérience.`,
      education: (value: string) => `Vous êtes titulaire d'${value}.`, noEducation: "Aucun diplôme n'est exigé.",
      skills: (value: string) => `Vous maîtrisez ${value}.`, plus: (value: string) => `Un atout : ${value}.`,
      speak: (value: string) => `Vous parlez ${value}.`, extra: (value: string) => `${value} : un atout.`,
    },
    it: {
      intro: `${input.company} cerca un/a ${input.title}${input.city ? ` a ${input.city}` : ''}.`, workload: 'Grado di occupazione:', and: 'e',
      remote: { hybrid: 'Telelavoro parziale possibile.', remote: 'Posizione completamente da remoto.', onsite: 'Lavoro in sede.' },
      entry: 'Neodiplomati benvenuti.', none: 'Non è richiesta esperienza.',
      years: (n: number) => `Hai almeno ${n} ${n === 1 ? 'anno' : 'anni'} di esperienza.`,
      education: (value: string) => `Hai ${value}.`, noEducation: 'Non è richiesto un titolo di studio.',
      skills: (value: string) => `Conosci ${value}.`, plus: (value: string) => `Costituisce un vantaggio: ${value}.`,
      speak: (value: string) => `Parli ${value}.`, extra: (value: string) => `${value}: un vantaggio.`,
    },
    en: {
      intro: `${input.company} is looking for a ${input.title}${input.city ? ` in ${input.city}` : ''}.`, workload: 'Workload:', and: 'and',
      remote: { hybrid: 'Hybrid work is possible.', remote: 'This position is fully remote.', onsite: 'You work on site.' },
      entry: 'Career starters are welcome.', none: 'No prior experience is required.',
      years: (n: number) => `You have at least ${n} ${n === 1 ? 'year' : 'years'} of relevant experience.`,
      education: (value: string) => `You hold ${value}.`, noEducation: 'No formal qualification is required.',
      skills: (value: string) => `You know ${value}.`, plus: (value: string) => `Nice to have: ${value}.`,
      speak: (value: string) => `You speak ${value}.`, extra: (value: string) => `${value} is an advantage.`,
    },
  }[language];
  const entry = input.entry ? t.entry : null;
  const experience = input.years === null ? null : input.years === 0 ? t.none : t.years(input.years);
  const education = input.noEducation ? t.noEducation : input.education ? t.education(input.education) : null;
  const remote = input.remote ? t.remote[input.remote as keyof typeof t.remote] : null;
  const all = [
    t.intro, input.workload ? `${t.workload} ${workloadText(input.workload)}.` : null, remote, entry, experience, education,
    input.required.length ? t.skills(list(input.required, t.and)) : null, input.preferred.length ? t.plus(list(input.preferred, t.and)) : null,
    input.languages.length ? t.speak(list(input.languages, t.and)) : null, input.extraLanguage ? t.extra(input.extraLanguage) : null,
  ].filter((sentence): sentence is string => Boolean(sentence));
  return { all, entry, experience, education, remote };
}
