export const families = ['AI Engineer', 'Data Scientist', 'Data Analyst', 'Data Engineer', 'Software Developer', 'Full-Stack Developer', 'Frontend / Web Developer', 'IT Support / Service Desk', 'QA / Test Engineer', 'Mobile Developer'];
export const cantons: Record<string, string> = { ZH: 'Zürich', BE: 'Bern', GE: 'Genève', VD: 'Vaud', BS: 'Basel-Stadt', TI: 'Ticino', SG: 'St. Gallen', LU: 'Luzern', AG: 'Aargau', AI: 'Appenzell Innerrhoden', AR: 'Appenzell Ausserrhoden', BL: 'Basel-Landschaft', FR: 'Fribourg', GL: 'Glarus', GR: 'Graubünden', JU: 'Jura', NE: 'Neuchâtel', NW: 'Nidwalden', OW: 'Obwalden', SH: 'Schaffhausen', SO: 'Solothurn', SZ: 'Schwyz', TG: 'Thurgau', UR: 'Uri', VS: 'Valais', ZG: 'Zug' };
export const seniorities = ['Junior', 'Intermediate', 'Senior', 'Unknown'];
export const industries = ['Technology', 'Financial services', 'Manufacturing', 'Public administration', 'Healthcare', 'Retail'];
export const languages = ['German', 'French', 'English', 'Italian'];
export const referenceDate = '2026-11-30';
export const demoSource = 'Market Radar synthetic dataset';

export type SkillUse = 'Required' | 'Preferred' | 'Used' | 'Mentioned';
export type Posting = {
  id: string;
  title: string;
  role: string;
  employer: string;
  industry: string;
  locations: string[];
  seniority: string;
  language: string;
  date: string;
  closed: string | null;
  internship: boolean;
  skills: { name: string; use: SkillUse }[];
  source: string;
  indicators?: Record<string,string>;
  evidence?: string;
  experience?: string;
  qualification?: string;
};

const roleSkills = [
  ['Python', 'PyTorch', 'SQL'], ['Python', 'Statistics', 'SQL'], ['SQL', 'Excel', 'Power BI'],
  ['Python', 'SQL', 'Docker'], ['Java', 'Git', 'SQL'], ['TypeScript', 'React', 'SQL'],
  ['JavaScript', 'CSS', 'Accessibility'], ['Microsoft 365', 'Troubleshooting', 'Networking'],
  ['Test automation', 'Git', 'Accessibility'], ['Swift', 'Kotlin', 'Git'],
  ['Excel', 'Power BI', 'Stakeholder communication'], ['SQL', 'Excel', 'Financial reporting'],
  ['Accessibility', 'French', 'Stakeholder communication'],
];

function generateDemo(): Posting[] {
  return Array.from({ length: 1000 }, (_, index) => {
    const rank = index < 900 ? index % 10 : 10 + index % 3;
    const role = [...families, 'Marketing Operations Specialist', 'Financial Controller', 'Public Services Coordinator'][rank];
    const month = (index * 7 + Math.floor(index / 31)) % 6;
    const day = 1 + index % 27;
    const date = `2026-${String(6 + month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const locations = ['ZH','BE','GE','VD','BS','TI','SG','LU'];
    const canton = locations[(index * 13 + Math.floor(index / 9)) % locations.length];
    const industry = rank >= 10 ? ['Retail', 'Financial services', 'Public administration'][rank - 10] : industries[(index + Math.floor(index / 7)) % industries.length];
    return {
      id: `demo-${index + 1}`, role, title: role, industry,
      employer: `Fictional ${['Alpine', 'Rhône', 'Helvetic', 'Limmat', 'Jura'][index % 5]} ${industry} Group`,
      locations: index % 39 === 0 ? [] : index % 17 === 0 && canton !== 'BE' ? [canton, 'BE'] : [canton],
      seniority: seniorities[(index + Math.floor(index / 13)) % seniorities.length],
      language: canton === 'TI' ? 'Italian' : ['GE', 'VD'].includes(canton) ? 'French' : index % 5 === 0 ? 'English' : 'German',
      date, closed: month < 4 && index % 3 !== 0 ? '2026-11-15' : null, internship: index % 23 === 0,
      skills: roleSkills[rank].map((name, i) => ({ name, use: (['Required', 'Preferred', 'Used', 'Mentioned'] as const)[(index + i) % 4] })),
      source: demoSource,
      evidence: `Synthetic observation ${index + 1}`,
    };
  });
}

export const demo = generateDemo();
export const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
export const monthLabel = (month: string) => new Intl.DateTimeFormat('en-CH', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
export const number = (value: number) => new Intl.NumberFormat('en-CH').format(value);
