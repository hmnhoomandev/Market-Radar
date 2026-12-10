// Hand-written distributions for the demo dataset (docs/restructure-plan.md R4). Every number and name here
// was invented for the demo by Claude; none is copied from x28 or computed on x28 data. Weights are relative,
// probabilities are per job. The employers are fictional; any likeness to a real company is accidental.

export const DEMO_SOURCE = 'demo';
export const DEMO_JOBS = 900;
export const DEMO_SEED = 20261210;

export type Weighted<T> = readonly (readonly [T, number])[];
export type PostingLanguage = 'de' | 'fr' | 'it' | 'en';
export type Region = 'de' | 'fr' | 'it';

/** Jobs per created month by months before the as-of month (index 1 = the last complete month). Index 0, the as-of month, is scaled by the days elapsed. */
export const monthWeights = [100, 96, 88, 80, 72, 64, 56, 48, 41, 35, 29, 24, 19, 15, 11, 8, 6, 4] as const;

export const cantonWeights: Weighted<string> = [
  ['ZH', 30], ['BE', 10], ['VD', 9], ['GE', 8], ['BS', 6], ['ZG', 5], ['AG', 5], ['LU', 5], ['SG', 4], ['TI', 3], ['BL', 3],
  ['FR', 2], ['SO', 2], ['VS', 2], ['NE', 1.5], ['TG', 1.5], ['SZ', 1.2], ['GR', 1.2], ['SH', 0.6], ['AR', 0.4], ['JU', 0.4],
  ['NW', 0.4], ['OW', 0.3], ['GL', 0.3], ['UR', 0.2], ['AI', 0.2],
];
export const NO_LOCATION = 0.07;
export const SECOND_CANTON = 0.06;
export const regionOf = (canton: string | undefined): Region =>
  canton === 'TI' ? 'it' : ['VD', 'GE', 'NE', 'JU', 'FR', 'VS'].includes(canton ?? '') ? 'fr' : 'de';
export const cities: Record<string, string> = {
  ZH: 'Zürich', BE: 'Bern', VD: 'Lausanne', GE: 'Genève', BS: 'Basel', ZG: 'Zug', AG: 'Aarau', LU: 'Luzern', SG: 'St. Gallen',
  TI: 'Lugano', BL: 'Liestal', FR: 'Fribourg', SO: 'Solothurn', VS: 'Sion', NE: 'Neuchâtel', TG: 'Frauenfeld', SZ: 'Schwyz',
  GR: 'Chur', SH: 'Schaffhausen', AR: 'Herisau', JU: 'Delémont', NW: 'Stans', OW: 'Sarnen', GL: 'Glarus', UR: 'Altdorf', AI: 'Appenzell',
};

export const postingLanguages: Record<Region, Weighted<PostingLanguage>> = {
  de: [['de', 70], ['en', 28], ['fr', 2]],
  fr: [['fr', 75], ['en', 22], ['de', 3]],
  it: [['it', 70], ['en', 15], ['de', 15]],
};
/** Required languages as combinations, by region; "none" states no language. */
export const languageSets: Record<Region, Weighted<string>> = {
  de: [['de', 30], ['de+en', 38], ['en', 10], ['de+fr', 5], ['de+fr+en', 5], ['de+it', 1], ['none', 8]],
  fr: [['fr', 28], ['fr+en', 32], ['en', 12], ['de+fr', 12], ['de+fr+en', 8], ['none', 8]],
  it: [['it', 25], ['it+en', 22], ['de+it', 22], ['de+it+en', 12], ['en', 8], ['none', 11]],
};
/** A further language named as an advantage only; the language panel leaves these out. */
export const PREFERRED_LANGUAGE = 0.12;
export const levels: Record<string, Weighted<string | null>> = {
  de: [['B1', 12], ['B2', 38], ['C1', 38], ['C2', 7], [null, 5]],
  fr: [['B1', 15], ['B2', 40], ['C1', 30], ['C2', 5], [null, 10]],
  it: [['B1', 15], ['B2', 40], ['C1', 30], ['C2', 5], [null, 10]],
  en: [['B1', 10], ['B2', 45], ['C1', 30], [null, 15]],
};

export const AGENCY_SHARE = 0.3;
export type Employer = { name: string; canton: string; weight: number; agency?: boolean; size: 'micro' | 'small' | 'medium' | 'large' };
export const employers: readonly Employer[] = [
  { name: 'Murmeli Software AG', canton: 'ZH', weight: 6, size: 'medium' },
  { name: 'Steinbock Data AG', canton: 'ZH', weight: 5, size: 'medium' },
  { name: 'Limmatfeld Informatik AG', canton: 'ZH', weight: 4, size: 'large' },
  { name: 'Gletscherblick Systems AG', canton: 'ZH', weight: 4, size: 'medium' },
  { name: 'Nebelmeer Cloud GmbH', canton: 'ZH', weight: 3, size: 'small' },
  { name: 'Zwölfi Digital AG', canton: 'ZH', weight: 2, size: 'small' },
  { name: 'Seequai Privatbank AG', canton: 'ZH', weight: 4, size: 'large' },
  { name: 'Versicherung Alpenhorn AG', canton: 'ZH', weight: 4, size: 'large' },
  { name: 'Stadtwerk Ostwind AG', canton: 'ZH', weight: 2, size: 'large' },
  { name: 'Aareknie Software AG', canton: 'BE', weight: 4, size: 'medium' },
  { name: 'Bärengraben IT AG', canton: 'BE', weight: 3, size: 'medium' },
  { name: 'Lauben Analytics GmbH', canton: 'BE', weight: 2, size: 'small' },
  { name: 'Lavaux Numérique SA', canton: 'VD', weight: 4, size: 'medium' },
  { name: 'Belvédère Logiciels SA', canton: 'VD', weight: 3, size: 'small' },
  { name: "Jet d'Eau Systèmes SA", canton: 'GE', weight: 4, size: 'medium' },
  { name: 'Plainpalais Data SA', canton: 'GE', weight: 3, size: 'small' },
  { name: 'Rheinknie Solutions AG', canton: 'BS', weight: 4, size: 'large' },
  { name: 'Fasnacht Informatik GmbH', canton: 'BS', weight: 2, size: 'small' },
  { name: 'Kirschtorte Tech AG', canton: 'ZG', weight: 3, size: 'small' },
  { name: 'Seeufer Fintech AG', canton: 'ZG', weight: 3, size: 'medium' },
  { name: 'Reusswelle Software AG', canton: 'LU', weight: 3, size: 'medium' },
  { name: 'Kapellbrücke Systems GmbH', canton: 'LU', weight: 2, size: 'small' },
  { name: 'Säntisblick IT AG', canton: 'SG', weight: 3, size: 'medium' },
  { name: 'Klosterhof Daten AG', canton: 'SG', weight: 2, size: 'small' },
  { name: 'Juraweid Informatik AG', canton: 'AG', weight: 3, size: 'medium' },
  { name: 'Lago Ceresio Tech SA', canton: 'TI', weight: 2, size: 'small' },
  { name: 'Castelgrande Software SA', canton: 'TI', weight: 2, size: 'small' },
  { name: 'Birsfeld Systems AG', canton: 'BL', weight: 2, size: 'small' },
  { name: 'Sarine Numérique SA', canton: 'FR', weight: 2, size: 'small' },
  { name: 'Weissenstein Software AG', canton: 'SO', weight: 2, size: 'small' },
  { name: 'Rhonetal Systems AG', canton: 'VS', weight: 2, size: 'small' },
  { name: 'Uhrwerk Logiciels SA', canton: 'NE', weight: 1, size: 'micro' },
  { name: 'Thurau IT GmbH', canton: 'TG', weight: 1, size: 'micro' },
  { name: 'Mythen Cloud AG', canton: 'SZ', weight: 1, size: 'micro' },
  { name: 'Calanda Digital AG', canton: 'GR', weight: 1, size: 'micro' },
  { name: 'Munot Data GmbH', canton: 'SH', weight: 1, size: 'micro' },
  { name: 'Gipfelwerk Personal AG', canton: 'ZH', weight: 6, size: 'medium', agency: true },
  { name: 'Talentfluss Recruiting GmbH', canton: 'ZH', weight: 5, size: 'small', agency: true },
  { name: 'Brückenschlag Staffing AG', canton: 'BE', weight: 3, size: 'small', agency: true },
  { name: 'Weitblick IT-Personal AG', canton: 'BS', weight: 3, size: 'small', agency: true },
  { name: 'Lac Bleu Placement SA', canton: 'GE', weight: 3, size: 'small', agency: true },
  { name: 'Ponte Lavoro SA', canton: 'TI', weight: 1, size: 'micro', agency: true },
];
/** Jobs whose employer comes from the job's own canton when one is listed there. */
export const HOME_CANTON = 0.7;

/** ESCO occupations used by the demo: public reference data (ESCO v1.2), labelled as ESCO labels them. */
export const occupations: Record<string, { uri: string; label: string }> = {
  'software developer': { uri: 'http://data.europa.eu/esco/occupation/f2b15a0e-e65a-438a-affb-29b9d50b77d1', label: 'software developer' },
  'software architect': { uri: 'http://data.europa.eu/esco/occupation/d0aa0792-4345-474b-9365-686cf4869d2e', label: 'software architect' },
  'ICT application developer': { uri: 'http://data.europa.eu/esco/occupation/bd272aee-adc9-4a06-a15c-a73b4b4a46a7', label: 'ICT application developer' },
  'embedded system designer': { uri: 'http://data.europa.eu/esco/occupation/10469d70-78a3-4650-9e29-d04de13c62c1', label: 'embedded system designer' },
  'web developer': { uri: 'http://data.europa.eu/esco/occupation/c40a2919-48a9-40ea-b506-1f34f693496d', label: 'web developer' },
  'user interface developer': { uri: 'http://data.europa.eu/esco/occupation/866c7813-2c03-47d7-9bdc-192cfbace57c', label: 'user interface developer' },
  'mobile application developer': { uri: 'http://data.europa.eu/esco/occupation/2ed56c3f-61d6-4f7e-9ef8-8849eb102e4c', label: 'mobile application developer' },
  'data analyst': { uri: 'http://data.europa.eu/esco/occupation/d3edb8f8-3a06-47a0-8fb9-9b212c006aa2', label: 'data analyst' },
  'data warehouse designer': { uri: 'http://data.europa.eu/esco/occupation/1562c7a3-c7d9-419d-b9b6-db26610bcf84', label: 'data warehouse designer' },
  'database administrator': { uri: 'http://data.europa.eu/esco/occupation/8c57af09-719c-42b3-be40-6ed4946236cc', label: 'database administrator' },
  'database developer': { uri: 'http://data.europa.eu/esco/occupation/b11e1742-5e28-4270-b081-b0193d85ee7d', label: 'database developer' },
  'data quality specialist': { uri: 'http://data.europa.eu/esco/occupation/7086d0ca-1e77-4690-89c9-7ed1a0478fa3', label: 'data quality specialist' },
  'data scientist': { uri: 'http://data.europa.eu/esco/occupation/258e46f9-0075-4a2e-adae-1ff0477e0f30', label: 'data scientist' },
  'ICT intelligent systems designer': { uri: 'http://data.europa.eu/esco/occupation/35553663-deab-4d9a-bf22-15c1625d28e8', label: 'ICT intelligent systems designer' },
  'ICT help desk agent': { uri: 'http://data.europa.eu/esco/occupation/aaeec9a7-dc57-4485-890c-86b3eef735f9', label: 'ICT help desk agent' },
  'ICT technician': { uri: 'http://data.europa.eu/esco/occupation/3e7bf729-4442-4b9f-ad5e-83111963795c', label: 'ICT technician' },
  'ICT help desk manager': { uri: 'http://data.europa.eu/esco/occupation/1242d99a-47f1-4a62-b884-33746db8a6ca', label: 'ICT help desk manager' },
  'ICT system administrator': { uri: 'http://data.europa.eu/esco/occupation/9e2e6e1e-363b-4e1b-a673-7bc0f7343300', label: 'ICT system administrator' },
  'ICT network administrator': { uri: 'http://data.europa.eu/esco/occupation/81480b40-a318-47f3-9b2c-56b69ed67d95', label: 'ICT network administrator' },
  'ICT network engineer': { uri: 'http://data.europa.eu/esco/occupation/cf2b03cd-feb7-4f47-90f6-ff1ed6016d3d', label: 'ICT network engineer' },
  'ICT network technician': { uri: 'http://data.europa.eu/esco/occupation/64c7d461-152c-477f-a8e2-c2c537e9d617', label: 'ICT network technician' },
  'ICT system integration consultant': { uri: 'http://data.europa.eu/esco/occupation/bd9d395a-d587-45c6-8d72-ceef226df9e1', label: 'ICT system integration consultant' },
  'ICT security administrator': { uri: 'http://data.europa.eu/esco/occupation/0464b062-cea6-4164-b10d-956c61956ae7', label: 'ICT security administrator' },
  'ICT security technician': { uri: 'http://data.europa.eu/esco/occupation/a44a1dc5-be08-4840-8bd5-770c4ac1ca6d', label: 'ICT security technician' },
  'chief ICT security officer': { uri: 'http://data.europa.eu/esco/occupation/276ba420-ef09-4a0e-b215-2c2e2f80ad28', label: 'chief ICT security officer' },
  'IT auditor': { uri: 'http://data.europa.eu/esco/occupation/cdd3d773-75a4-4f35-bd1d-1ac720afcf9d', label: 'IT auditor' },
  'software tester': { uri: 'http://data.europa.eu/esco/occupation/106f79e4-6264-45f1-9e7a-297435cd684b', label: 'software tester' },
  'ICT test analyst': { uri: 'http://data.europa.eu/esco/occupation/0ab5c12c-c1c1-4772-8345-aa287d0e391d', label: 'ICT test analyst' },
  'ICT application configurator': { uri: 'http://data.europa.eu/esco/occupation/456ed487-02f2-45c9-9213-d0fd8e9a069d', label: 'ICT application configurator' },
  'ICT business analyst': { uri: 'http://data.europa.eu/esco/occupation/fe0fa514-b48d-4a53-9757-a283c0baacf0', label: 'ICT business analyst' },
  'ICT system analyst': { uri: 'http://data.europa.eu/esco/occupation/a6a0b60f-08da-4faa-bf54-942987efb471', label: 'ICT system analyst' },
  'user interface designer': { uri: 'http://data.europa.eu/esco/occupation/96e20037-0a25-4bf6-a25e-808d1605d890', label: 'user interface designer' },
  'user experience analyst': { uri: 'http://data.europa.eu/esco/occupation/faed411a-f920-4100-86a8-b877928b429c', label: 'user experience analyst' },
  'ICT project manager': { uri: 'http://data.europa.eu/esco/occupation/8b6388a4-4904-471b-9331-d3b1211f5525', label: 'ICT project manager' },
  'ICT operations manager': { uri: 'http://data.europa.eu/esco/occupation/f0ca39a8-1e30-487c-95f9-ef2d5e734adc', label: 'ICT operations manager' },
  'enterprise architect': { uri: 'http://data.europa.eu/esco/occupation/2bef94db-0088-4507-982a-2ca717529adb', label: 'enterprise architect' },
  'ICT consultant': { uri: 'http://data.europa.eu/esco/occupation/b1c80369-067e-4041-84c8-dbe65640a5d8', label: 'ICT consultant' },
};

type Education = 'none' | 'eba' | 'efz' | 'hf' | 'bachelor' | 'master';
const vocational: Weighted<Education | null> = [['efz', 45], ['eba', 4], ['hf', 18], ['bachelor', 10], ['none', 2], [null, 21]];
const mixed: Weighted<Education | null> = [['efz', 22], ['hf', 18], ['bachelor', 32], ['master', 6], ['none', 1], [null, 21]];
const academic: Weighted<Education | null> = [['efz', 6], ['hf', 10], ['bachelor', 42], ['master', 24], [null, 18]];

type Remote = 'onsite' | 'hybrid' | 'remote' | null;
const office: Weighted<Remote> = [['hybrid', 55], ['onsite', 30], ['remote', 10], [null, 5]];
const onSite: Weighted<Remote> = [['onsite', 60], ['hybrid', 35], ['remote', 2], [null, 3]];

export type Titles = Record<'de' | 'fr' | 'en', readonly string[]>;
export type FamilyProfile = {
  weight: number;
  /**
   * Weight multipliers for jobs created 1–3, 4–6 and 7 or more months before the as-of month: the demo's story
   * for "What is rising or falling?". Without it the family's share stays level.
   */
  trend?: readonly [number, number, number];
  /** Share of jobs open to beginners; a further UNCLEAR share does not say. */
  entry: number;
  education: Weighted<Education | null>;
  remote: Weighted<Remote>;
  occupations: Weighted<string | null>;
  titles: Titles;
  /** Catalogue skills or tools (ids without the tech: prefix) and the probability that a job names each. */
  skills: Readonly<Record<string, number>>;
  /** Added to the base soft-skill probabilities. */
  soft?: Readonly<Record<string, number>>;
};
export const UNCLEAR = 0.16;

/** Keys are role family ids without the rf: prefix (config/role-families.csv). */
export const families: Readonly<Record<string, FamilyProfile>> = {
  'software-developer': {
    weight: 18, entry: 0.3, education: academic, remote: office,
    occupations: [['software developer', 60], ['ICT application developer', 20], ['software architect', 8], ['embedded system designer', 6], [null, 6]],
    titles: { de: ['Software Engineer', 'Softwareentwickler/in', 'Applikationsentwickler/in'], fr: ['Développeur·euse logiciel', 'Ingénieur·e logiciel'], en: ['Software Engineer', 'Backend Developer', '.NET Developer', 'Java Developer'] },
    skills: {
      java: 0.35, spring: 0.22, csharp: 0.28, dotnet: 0.25, aspnet: 0.12, python: 0.22, typescript: 0.22, javascript: 0.18, sql: 0.4, postgresql: 0.12,
      mssql: 0.12, git: 0.45, docker: 0.25, kubernetes: 0.14, azure: 0.16, aws: 0.14, rest: 0.3, microservices: 0.14, scrum: 0.35, jira: 0.2,
      'gitlab-ci': 0.1, jenkins: 0.08, junit: 0.12, angular: 0.14, react: 0.12, kotlin: 0.06, go: 0.05,
    },
  },
  'web-frontend-developer': {
    weight: 8, entry: 0.4, education: mixed, remote: office,
    occupations: [['web developer', 65], ['user interface developer', 30], [null, 5]],
    titles: { de: ['Frontend-Entwickler/in', 'Webentwickler/in'], fr: ['Développeur·euse front-end', 'Développeur·euse web'], en: ['Frontend Developer', 'Web Developer', 'React Developer'] },
    skills: {
      javascript: 0.5, typescript: 0.5, react: 0.4, angular: 0.25, vue: 0.18, html: 0.45, css: 0.45, sass: 0.12, tailwind: 0.1, nextjs: 0.1, nodejs: 0.2,
      rest: 0.25, git: 0.45, jest: 0.15, cypress: 0.12, wordpress: 0.08, typo3: 0.06, scrum: 0.25,
    },
    soft: { creativity: 0.15 },
  },
  'full-stack-developer': {
    weight: 7, entry: 0.25, education: academic, remote: office,
    occupations: [['software developer', 45], ['web developer', 35], [null, 20]],
    titles: { de: ['Full-Stack-Entwickler/in'], fr: ['Développeur·euse full-stack'], en: ['Full-Stack Developer', 'Full-Stack Engineer'] },
    skills: {
      typescript: 0.5, javascript: 0.35, react: 0.35, angular: 0.25, nodejs: 0.35, java: 0.2, spring: 0.15, csharp: 0.15, dotnet: 0.12, python: 0.15,
      sql: 0.4, postgresql: 0.2, mongodb: 0.12, docker: 0.35, kubernetes: 0.15, aws: 0.2, azure: 0.15, git: 0.5, rest: 0.35, graphql: 0.1,
      'github-actions': 0.12, 'gitlab-ci': 0.12, scrum: 0.3,
    },
  },
  'mobile-developer': {
    weight: 4, trend: [0.6, 0.8, 1.2], entry: 0.25, education: academic, remote: office,
    occupations: [['mobile application developer', 90], [null, 10]],
    titles: { de: ['Mobile Developer iOS/Android', 'App-Entwickler/in'], fr: ['Développeur·euse mobile'], en: ['iOS Developer', 'Android Developer', 'Mobile Engineer'] },
    skills: {
      swift: 0.45, swiftui: 0.25, ios: 0.55, kotlin: 0.45, android: 0.55, 'jetpack-compose': 0.15, flutter: 0.2, dart: 0.15, 'react-native': 0.15,
      rest: 0.35, git: 0.45, 'github-actions': 0.1, scrum: 0.3,
    },
  },
  'data-analyst-bi': {
    weight: 7, entry: 0.35, education: mixed, remote: office,
    occupations: [['data analyst', 70], ['data quality specialist', 15], [null, 15]],
    titles: { de: ['Data Analyst', 'BI-Spezialist/in', 'Reporting-Analyst/in'], fr: ['Analyste de données', 'Spécialiste BI'], en: ['Data Analyst', 'BI Developer', 'Business Intelligence Analyst'] },
    skills: {
      sql: 0.7, 'power-bi': 0.45, tableau: 0.2, qlik: 0.08, excel: 0.45, python: 0.3, pandas: 0.12, 'r-lang': 0.1, 'data-warehousing': 0.2,
      snowflake: 0.06, 'sap-bw': 0.06, 'data-modelling': 0.2, 'bi-reporting': 0.3,
    },
    soft: { 'analytical-thinking': 0.35 },
  },
  'data-engineer': {
    weight: 5, entry: 0.2, education: academic, remote: office,
    occupations: [['data warehouse designer', 35], ['database developer', 25], ['database administrator', 20], [null, 20]],
    titles: { de: ['Data Engineer', 'Datenbankentwickler/in'], fr: ['Data Engineer', 'Ingénieur·e données'], en: ['Data Engineer', 'Analytics Engineer', 'Database Engineer'] },
    skills: {
      sql: 0.7, python: 0.6, spark: 0.3, databricks: 0.25, airflow: 0.2, kafka: 0.15, dbt: 0.15, snowflake: 0.15, 'azure-data-factory': 0.15,
      azure: 0.3, aws: 0.25, docker: 0.2, kubernetes: 0.1, 'data-modelling': 0.35, 'data-warehousing': 0.35, git: 0.35, postgresql: 0.15, mssql: 0.12,
    },
    soft: { 'analytical-thinking': 0.25 },
  },
  'data-scientist-ai': {
    weight: 5, trend: [2.8, 1.6, 0.7], entry: 0.2, education: academic, remote: office,
    occupations: [['data scientist', 75], ['ICT intelligent systems designer', 15], [null, 10]],
    titles: { de: ['Data Scientist', 'Machine-Learning-Ingenieur/in'], fr: ['Data Scientist', 'Ingénieur·e IA'], en: ['Data Scientist', 'Machine Learning Engineer', 'AI Engineer'] },
    skills: {
      python: 0.85, pandas: 0.35, numpy: 0.25, 'scikit-learn': 0.35, pytorch: 0.3, tensorflow: 0.2, langchain: 0.15, 'hugging-face': 0.15, mlflow: 0.1,
      sql: 0.5, 'r-lang': 0.12, spark: 0.12, databricks: 0.12, 'azure-ml': 0.08, aws: 0.15, azure: 0.15, docker: 0.15, git: 0.35, jupyter: 0.15,
    },
    soft: { 'analytical-thinking': 0.4, creativity: 0.1 },
  },
  'it-support': {
    weight: 15, trend: [0.85, 1, 1], entry: 0.6, education: vocational, remote: onSite,
    occupations: [['ICT help desk agent', 55], ['ICT technician', 35], ['ICT help desk manager', 5], [null, 5]],
    titles: { de: ['ICT-Supporter/in', 'IT-Supporter/in 1st/2nd Level', 'Service-Desk-Mitarbeiter/in'], fr: ['Technicien·ne support IT', 'Collaborateur·trice helpdesk'], en: ['IT Support Specialist', 'Service Desk Agent', 'IT Support Engineer'] },
    skills: {
      windows: 0.7, 'microsoft-365': 0.55, 'active-directory': 0.45, intune: 0.25, sccm: 0.15, jamf: 0.06, servicenow: 0.2, topdesk: 0.1,
      'jira-service-management': 0.08, itil: 0.3, 'tcp-ip': 0.2, 'dns-dhcp': 0.1, teamviewer: 0.12, outlook: 0.2, macos: 0.15, exchange: 0.1,
      vmware: 0.08, powershell: 0.12,
    },
    soft: { 'customer-orientation': 0.35, friendliness: 0.15, resilience: 0.1 },
  },
  'system-network-engineer': {
    weight: 11, entry: 0.3, education: vocational, remote: onSite,
    occupations: [['ICT system administrator', 45], ['ICT network administrator', 20], ['ICT network engineer', 15], ['ICT network technician', 10], ['ICT system integration consultant', 5], [null, 5]],
    titles: { de: ['Systemtechniker/in', 'System Engineer', 'Netzwerktechniker/in', 'ICT-Systemspezialist/in'], fr: ['Ingénieur·e système', 'Administrateur·trice réseau'], en: ['System Engineer', 'Network Engineer', 'Systems Administrator'] },
    skills: {
      'windows-server': 0.5, linux: 0.45, vmware: 0.4, 'hyper-v': 0.15, 'active-directory': 0.35, 'entra-id': 0.15, cisco: 0.35, 'tcp-ip': 0.3, vpn: 0.2,
      wlan: 0.15, fortinet: 0.15, veeam: 0.15, netapp: 0.08, exchange: 0.12, powershell: 0.25, bash: 0.12, azure: 0.25, 'microsoft-365': 0.25,
      itil: 0.2, prtg: 0.08, ansible: 0.08, ccna: 0.12,
    },
  },
  'cloud-devops-engineer': {
    weight: 7, trend: [2, 1.4, 0.8], entry: 0.15, education: academic, remote: office,
    occupations: [['ICT system administrator', 30], ['ICT system integration consultant', 25], [null, 45]],
    titles: { de: ['DevOps Engineer', 'Cloud Engineer', 'Platform Engineer'], fr: ['Ingénieur·e DevOps', 'Ingénieur·e cloud'], en: ['DevOps Engineer', 'Cloud Engineer', 'Site Reliability Engineer'] },
    skills: {
      kubernetes: 0.6, docker: 0.55, terraform: 0.45, aws: 0.4, azure: 0.45, gcp: 0.12, ansible: 0.2, helm: 0.2, argocd: 0.12, 'github-actions': 0.2,
      'gitlab-ci': 0.25, jenkins: 0.12, 'azure-devops': 0.2, linux: 0.45, bash: 0.25, python: 0.3, go: 0.08, prometheus: 0.2, grafana: 0.2,
      git: 0.45, openshift: 0.1,
    },
  },
  'it-security': {
    weight: 5, trend: [1.5, 1.2, 0.9], entry: 0.15, education: academic, remote: office,
    occupations: [['ICT security administrator', 35], ['ICT security technician', 25], ['chief ICT security officer', 10], ['IT auditor', 15], [null, 15]],
    titles: { de: ['IT Security Engineer', 'Cyber-Security-Spezialist/in', 'Informationssicherheitsbeauftragte/r'], fr: ['Ingénieur·e sécurité IT', 'Analyste SOC'], en: ['Security Engineer', 'SOC Analyst', 'Information Security Officer'] },
    skills: {
      'iso-27001': 0.3, nist: 0.12, gdpr: 0.15, cissp: 0.15, cism: 0.08, sentinel: 0.15, splunk: 0.15, qradar: 0.08, crowdstrike: 0.1, defender: 0.15,
      fortinet: 0.15, 'palo-alto': 0.15, iam: 0.25, cyberark: 0.08, okta: 0.06, owasp: 0.15, 'burp-suite': 0.06, 'vulnerability-scanners': 0.15,
      linux: 0.25, windows: 0.2, azure: 0.15, python: 0.15,
    },
    soft: { integrity: 0.25, 'analytical-thinking': 0.15 },
  },
  'qa-test': {
    weight: 4, entry: 0.45, education: mixed, remote: office,
    occupations: [['software tester', 70], ['ICT test analyst', 25], [null, 5]],
    titles: { de: ['Software-Tester/in', 'Testautomatisierer/in', 'QA Engineer'], fr: ['Testeur·euse logiciel', 'Ingénieur·e QA'], en: ['QA Engineer', 'Test Automation Engineer', 'Software Tester'] },
    skills: {
      selenium: 0.35, cypress: 0.2, playwright: 0.15, testng: 0.08, junit: 0.12, jmeter: 0.1, postman: 0.2, tosca: 0.15, 'robot-framework': 0.1,
      istqb: 0.35, jira: 0.35, xray: 0.1, testrail: 0.1, java: 0.25, javascript: 0.15, python: 0.15, sql: 0.3, scrum: 0.35,
    },
    soft: { conscientiousness: 0.25, 'quality-awareness': 0.25 },
  },
  'erp-sap-consultant': {
    weight: 6, trend: [0.35, 0.7, 1.4], entry: 0.15, education: mixed, remote: office,
    occupations: [['ICT application configurator', 70], ['ICT consultant', 20], [null, 10]],
    titles: { de: ['SAP-Berater/in', 'ERP-Applikationsverantwortliche/r', 'SAP FI/CO Consultant'], fr: ['Consultant·e SAP', 'Consultant·e ERP'], en: ['SAP Consultant', 'ERP Consultant', 'SAP Developer'] },
    skills: {
      'sap-s4hana': 0.45, 'sap-fico': 0.25, 'sap-mm': 0.2, 'sap-sd': 0.2, 'sap-pp': 0.08, 'sap-hcm': 0.06, abap: 0.2, 'sap-btp': 0.08, 'dynamics-365': 0.15,
      'business-central': 0.12, abacus: 0.15, proffix: 0.05, sql: 0.25, excel: 0.25, 'requirements-engineering': 0.2,
    },
    soft: { 'customer-orientation': 0.2, communication: 0.1 },
  },
  'business-analyst': {
    weight: 4, entry: 0.2, education: academic, remote: office,
    occupations: [['ICT business analyst', 65], ['ICT system analyst', 30], [null, 5]],
    titles: { de: ['Business Analyst', 'Requirements Engineer'], fr: ['Business analyst', 'Analyste fonctionnel·le'], en: ['Business Analyst', 'IT Business Analyst', 'Requirements Engineer'] },
    skills: {
      'requirements-engineering': 0.55, ireb: 0.15, bpmn: 0.3, uml: 0.25, sql: 0.35, jira: 0.4, confluence: 0.3, scrum: 0.4, safe: 0.1, excel: 0.35,
      'power-bi': 0.15, hermes: 0.1, prince2: 0.06,
    },
    soft: { communication: 0.2, 'analytical-thinking': 0.2, presentation: 0.15 },
  },
  'ux-ui-designer': {
    weight: 2, entry: 0.3, education: mixed, remote: office,
    occupations: [['user interface designer', 55], ['user experience analyst', 40], [null, 5]],
    titles: { de: ['UX/UI Designer/in'], fr: ['Designer UX/UI'], en: ['UX Designer', 'UI Designer', 'Product Designer'] },
    skills: { html: 0.3, css: 0.3, javascript: 0.12, react: 0.08, scrum: 0.2, jira: 0.2, confluence: 0.15, miro: 0.2 },
    soft: { creativity: 0.4, communication: 0.15 },
  },
  'other-it': {
    weight: 6, entry: 0.1, education: academic, remote: office,
    occupations: [['ICT project manager', 40], ['ICT operations manager', 20], ['enterprise architect', 15], ['ICT consultant', 15], [null, 10]],
    titles: { de: ['ICT-Projektleiter/in', 'Leiter/in Informatik', 'Enterprise Architect'], fr: ['Chef·fe de projet IT', 'Responsable informatique'], en: ['IT Project Manager', 'Head of IT', 'Enterprise Architect'] },
    skills: {
      itil: 0.3, hermes: 0.12, prince2: 0.1, pmp: 0.08, togaf: 0.1, archimate: 0.06, azure: 0.15, aws: 0.1, 'microsoft-365': 0.15, scrum: 0.2,
      jira: 0.2, sql: 0.15, cobit: 0.06, excel: 0.2,
    },
    soft: { leadership: 0.3, communication: 0.15, 'entrepreneurial-thinking': 0.1 },
  },
};

/** Base soft-skill probabilities per job; ids without the soft: prefix (config/soft-skills.csv). */
export const softSkills: Readonly<Record<string, number>> = {
  teamwork: 0.42, communication: 0.4, independence: 0.28, 'structured-work': 0.22, 'problem-solving': 0.2, commitment: 0.2,
  'customer-orientation': 0.15, 'analytical-thinking': 0.15, conscientiousness: 0.14, responsibility: 0.14, resilience: 0.12,
  'willingness-to-learn': 0.1, adaptability: 0.1, 'quality-awareness': 0.08, organisation: 0.08, presentation: 0.06, 'agile-mindset': 0.06,
  creativity: 0.04, leadership: 0.04, intercultural: 0.04, friendliness: 0.05, 'tech-affinity': 0.06, motivation: 0.06,
};
/** Added for jobs open to beginners. */
export const beginnerSoft: Readonly<Record<string, number>> = { 'willingness-to-learn': 0.3, motivation: 0.2, 'tech-affinity': 0.1 };

/** A named skill is a requirement with this probability, otherwise an advantage. */
export const REQUIRED_SKILL = 0.7;

export const workloads: Weighted<readonly [number, number] | null> = [[[100, 100], 30], [[80, 100], 50], [[60, 80], 6], [[60, 100], 4], [null, 10]];
export const experienceYears: Weighted<number | null> = [[2, 28], [3, 30], [5, 22], [8, 6], [null, 14]];
export const beginnerYears: Weighted<number | null> = [[0, 45], [1, 30], [null, 25]];

/** Words for the generated posting texts. */
export const words = {
  language: {
    de: { de: 'Deutsch', fr: 'Französisch', it: 'Italienisch', en: 'Englisch' },
    fr: { de: 'allemand', fr: 'français', it: 'italien', en: 'anglais' },
    it: { de: 'tedesco', fr: 'francese', it: 'italiano', en: 'inglese' },
    en: { de: 'German', fr: 'French', it: 'Italian', en: 'English' },
  },
  education: {
    de: { eba: 'ein EBA', efz: 'ein EFZ', hf: 'einen HF-Abschluss', bachelor: 'einen Bachelor', master: 'einen Master' },
    fr: { eba: 'une AFP', efz: 'un CFC', hf: 'un diplôme ES', bachelor: 'un bachelor', master: 'un master' },
    it: { eba: 'un CFP', efz: 'un AFC', hf: 'un diploma SSS', bachelor: 'un bachelor', master: 'un master' },
    en: { eba: 'a federal VET certificate (EBA)', efz: 'a federal VET diploma (EFZ)', hf: 'a higher professional diploma (HF)', bachelor: "a bachelor's degree", master: "a master's degree" },
  },
} as const;
