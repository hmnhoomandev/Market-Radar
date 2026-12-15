/* Shared fake data for the whole prototype. Seeded, so every page sees the same 900 jobs.
   Usage: <script src="data.js"></script>, then window.MR = { JOBS, ROLES, CANT, AB, NAME, TILES, MON, MFULL, ASOF, SOURCE, ... }.
   Job fields: id, ref, title, role, cantons[] (first = main), month (0=Jun .. 6=Dec), day, date, exp (0=0–1y,1=1–3,2=3–5,3=5+),
   beg (open to beginners), companyType (who posted it), lang (posting language), langReq[], co (employer group for charts, 'Smaller employers' is one group),
   employer (display name), skills[], workload.  All data is generated; aggregate use only. */
(function () {
  const mk = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rnd = mk(7), rnd2 = mk(99);
  const pickW = (o, r = rnd) => { const e = Object.entries(o), T = e.reduce((a, [, w]) => a + w, 0); let x = r() * T; for (const [k, w] of e) { if ((x -= w) < 0) return k; } return e[0][0]; };
  const MON = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MFULL = ['June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ASOF = '14 Dec 2026';
  const SOURCE = { name: 'Swiss IT job postings (demo sample)', url: 'brief.html#sources', asOf: ASOF };
  // role: [weight, share open to beginners, {skill: [weight, drift over months]}]
  const ROLES = {
    'Web developer': [17, .46, { 'HTML & CSS': [9, 0], JavaScript: [9, 0], TypeScript: [5, .8], React: [5, .7], Git: [5, 0], PHP: [3, -.7], jQuery: [2, -.9], Figma: [2, .2] }],
    'IT support': [19, .62, { Windows: [8, 0], 'Microsoft 365': [7, .3], Networking: [5, 0], ITIL: [3, -.4], Linux: [3, 0], Excel: [3, -.6], English: [4, 0] }],
    'Data analyst': [12, .45, { SQL: [9, 0], Excel: [7, -.5], Python: [6, .8], 'Power BI': [5, .4], Tableau: [3, -.3], English: [3, 0] }],
    'Software developer': [22, .2, { Java: [8, -.2], Python: [5, .7], SQL: [4, 0], Git: [5, 0], Docker: [3, .5], TypeScript: [3, .8], 'C#': [4, 0] }],
    'Data engineer': [7, .12, { Python: [8, .6], SQL: [8, 0], AWS: [5, .5], Docker: [3, .4], Spark: [3, 0] }],
    'Cloud / DevOps': [9, .1, { AWS: [8, .6], Docker: [6, .4], Kubernetes: [5, .6], Linux: [6, 0], Git: [4, 0] }],
    Security: [5, .12, { Linux: [4, 0], Networking: [5, 0], SIEM: [3, .3], Python: [3, .5] }],
    'QA / Test': [6, .3, { Selenium: [5, -.3], Python: [3, .5], Java: [3, 0], SQL: [3, 0], Git: [3, 0] }],
    'Business analyst': [6, .25, { SQL: [5, 0], Excel: [6, -.5], Jira: [4, 0], 'Power BI': [3, .4] }],
    'Product / Project': [4, .2, { Jira: [5, 0], Excel: [3, -.4], English: [3, 0] }],
  };
  const CANT = { Zürich: 26, Bern: 11, Genève: 9, Vaud: 9, 'Basel-Stadt': 8, Aargau: 7, Luzern: 6, Zug: 6, 'St. Gallen': 5, Ticino: 4, Fribourg: 3, Solothurn: 2, 'Basel-Landschaft': 3, Thurgau: 2.5, Schwyz: 2, Valais: 2, Schaffhausen: 1.5, Graubünden: 1.5, Neuchâtel: 1.5, Jura: 1, 'Appenzell Ausserrhoden': .5, Nidwalden: .5, Obwalden: .4, Glarus: .3, 'Appenzell Innerrhoden': .3, Uri: .3 };
  const AB = { Zürich: 'ZH', Bern: 'BE', Genève: 'GE', Vaud: 'VD', 'Basel-Stadt': 'BS', Aargau: 'AG', Luzern: 'LU', Zug: 'ZG', 'St. Gallen': 'SG', Ticino: 'TI', Fribourg: 'FR', Solothurn: 'SO', 'Basel-Landschaft': 'BL', Thurgau: 'TG', Schwyz: 'SZ', Valais: 'VS', Schaffhausen: 'SH', Graubünden: 'GR', Neuchâtel: 'NE', Jura: 'JU', 'Appenzell Ausserrhoden': 'AR', Nidwalden: 'NW', Obwalden: 'OW', Glarus: 'GL', 'Appenzell Innerrhoden': 'AI', Uri: 'UR' };
  const NAME = Object.fromEntries(Object.entries(AB).map(([n, a]) => [a, n]));
  // Simplified tile-grid map of Switzerland: abbreviation -> [column, row].
  const TILES = { BS: [1, 0], SH: [3, 0], TG: [5, 0], JU: [0, 1], BL: [1, 1], AG: [2, 1], ZH: [3, 1], SG: [5, 1], AR: [6, 1], NE: [0, 2], SO: [1, 2], LU: [2, 2], ZG: [3, 2], SZ: [4, 2], GL: [5, 2], AI: [6, 2], FR: [0, 3], BE: [1, 3], OW: [2, 3], NW: [3, 3], UR: [4, 3], GR: [5, 3], VD: [0, 4], VS: [2, 4], TI: [4, 4], GE: [0, 5] };
  const FRENCH = ['Genève', 'Vaud', 'Fribourg', 'Neuchâtel', 'Jura', 'Valais'];
  const COS = { Swisscom: 12, UBS: 11, 'Swiss Post': 8, SBB: 8, Zühlke: 7, Adnovum: 5, Roche: 6, Novartis: 6, Migros: 5, Sunrise: 5, Axa: 4, Mobiliar: 4, Hirslanden: 3, 'Smaller employers': 16 };
  const SMALL = ['Alpina Software AG', 'Limmat Systems GmbH', 'Rhein Digital AG', 'Jura IT Services SA', 'Matterhorn Data AG', 'Lakeview Tech SA', 'Bärn Web Studio', 'Säntis Solutions AG', 'Pilatus Apps GmbH', 'Aare Cloud AG', 'Léman Réseaux SA', 'Gotthard Security AG',
    // appended names (agencies and public bodies) are made-up
    'Talent Bridge AG', 'Staffwerk Schweiz AG', 'Careerline Personal AG', 'Jobnetz Recruiting GmbH', 'Profil Personal SA', 'Teamplus Staffing AG', 'Hochschule Seeland', 'Kanton Mittelland IT'];
  // company type per employer, so one employer is always one type
  const CTYPES = ['Product company', 'IT services & consulting', 'Startup', 'Public sector & education', 'Recruitment / staffing agency', 'Other'];
  const [PRO, ITS, STA, PUB, AGE, OTH] = CTYPES;   // Other = banks, insurers, pharma, retail, hospitals: IT is not their product
  const ETYPE = { Swisscom: ITS, UBS: OTH, Roche: OTH, Novartis: OTH, Migros: OTH, Sunrise: PRO, Axa: OTH, Mobiliar: OTH, Hirslanden: OTH, 'Swiss Post': PUB, SBB: PUB, 'Zühlke': ITS, Adnovum: ITS,
    'Alpina Software AG': PRO, 'Limmat Systems GmbH': ITS, 'Rhein Digital AG': ITS, 'Jura IT Services SA': ITS, 'Matterhorn Data AG': PRO, 'Lakeview Tech SA': STA, 'Bärn Web Studio': STA, 'Säntis Solutions AG': ITS, 'Pilatus Apps GmbH': STA, 'Aare Cloud AG': PRO, 'Léman Réseaux SA': ITS, 'Gotthard Security AG': PRO,
    'Talent Bridge AG': AGE, 'Staffwerk Schweiz AG': AGE, 'Careerline Personal AG': AGE, 'Jobnetz Recruiting GmbH': AGE, 'Profil Personal SA': AGE, 'Teamplus Staffing AG': AGE, 'Hochschule Seeland': PUB, 'Kanton Mittelland IT': PUB };
  const TITLES = {
    'Web developer': ['Frontend Developer', 'Web Developer', 'Full-Stack Web Developer', 'React Developer', 'Web Engineer'],
    'IT support': ['IT Support Specialist', 'Service Desk Agent', 'Helpdesk Technician', 'IT Support Engineer', 'Desktop Support Technician'],
    'Data analyst': ['Data Analyst', 'BI Analyst', 'Reporting Analyst', 'Data Analyst (Power BI)'],
    'Software developer': ['Software Engineer', 'Backend Developer', 'Java Developer', '.NET Developer', 'Software Developer'],
    'Data engineer': ['Data Engineer', 'ETL Developer', 'Analytics Engineer'],
    'Cloud / DevOps': ['DevOps Engineer', 'Cloud Engineer', 'Site Reliability Engineer', 'Platform Engineer'],
    Security: ['Security Analyst', 'IT Security Engineer', 'SOC Analyst'],
    'QA / Test': ['QA Engineer', 'Test Automation Engineer', 'Software Tester'],
    'Business analyst': ['Business Analyst', 'IT Business Analyst', 'Requirements Engineer'],
    'Product / Project': ['IT Project Manager', 'Product Owner', 'Scrum Master'],
  };
  const EXP_TEXT = ['0–1 years', '1–3 years', '3–5 years', '5+ years'];

  const JOBS = Array.from({ length: 900 }, (_, i) => {
    const role = pickW(Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v[0]])));
    const c = pickW(CANT), cantons = [c];
    if (rnd() < .12) { const o = pickW(CANT); if (o !== c) cantons.push(o); }
    const month = +pickW({ 0: 11, 1: 12, 2: 13, 3: 15, 4: 16, 5: 17, 6: 9 });
    const beg = rnd() < ROLES[role][1] * (1 + (month - 3) * .025);
    const exp = beg ? (rnd() < .55 ? 0 : 1) : +pickW({ 1: 2, 2: 4, 3: 3 });
    const lang = FRENCH.includes(c) ? pickW({ French: 80, English: 20 }) : c === 'Ticino' ? pickW({ Italian: 60, English: 20, German: 20 }) : pickW({ German: 65, English: 35 });
    const pool = Object.entries(ROLES[role][2]).map(([k, [w, d]]) => [k, w * Math.max(.15, 1 + d * (month - 3) / 3)]);
    const n = 2 + Math.floor(rnd() * 3), skills = [];
    for (let q = 0; q < n && pool.length; q++) { const T = pool.reduce((a, [, w]) => a + w, 0); let r = rnd() * T, k = 0; while (k < pool.length - 1 && (r -= pool[k][1]) >= 0) k++; skills.push(pool[k][0]); pool.splice(k, 1); }
    const co = pickW(COS);
    // fields below use a second generator so the first one (and with it the counts above) stay stable
    const base = TITLES[role][Math.floor(rnd2() * TITLES[role].length)];
    const title = exp === 0 ? (rnd2() < .5 ? 'Junior ' : '') + base : exp === 3 ? 'Senior ' + base : base;
    const day = 1 + Math.floor(rnd2() * (month === 6 ? 14 : 28));
    const employer = co === 'Smaller employers' ? SMALL[Math.floor(rnd2() * SMALL.length)] : co;
    const langReq = lang === 'German' ? ['German C1'] : lang === 'French' ? ['French C1'] : lang === 'Italian' ? ['Italian C1'] : ['English C1'];
    if (lang !== 'English' && rnd2() < .6) langReq.push('English B2');
    if (lang === 'German' && rnd2() < .2) langReq.push('French B1');
    const workload = pickW({ '100%': 5, '80–100%': 4, '60–80%': 1 }, rnd2);
    return { id: i, ref: 'J-' + (1000 + i), title, role, cantons, month, day, date: `${day} ${MON[month]} 2026`, sort: month * 100 + day, exp, beg, lang, langReq, co, employer, companyType: ETYPE[employer], skills, workload };
  });
  JOBS.sort((a, b) => b.sort - a.sort || a.id - b.id);
  window.MR = { CTYPES, ETYPE, JOBS, ROLES, CANT, AB, NAME, TILES, FRENCH, COS, MON, MFULL, ASOF, SOURCE, EXP_TEXT, TARGET_ROLES: ['Web developer', 'IT support', 'Data analyst'] };
})();
