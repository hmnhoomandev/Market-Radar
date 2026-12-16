import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// db/019_titles.sql: only how names are shown. The titles here are made up after the shapes real postings have.
const titles: [string, string][] = [
  ['Software Engineer 80-100%', 'Software Engineer'],
  ['Junior Developer (m/w/d) 80 - 100 %', 'Junior Developer'],
  ['IT Support 40-60% (w, m, d) in Bern 40% - 60%', 'IT Support in Bern'],
  ['System Engineer (80-100)% (all genders)', 'System Engineer'],
  ['Solution Designer - m/w (100%)', 'Solution Designer'],
  ['Développeur H/F à 50%', 'Développeur'],
  ['ICT\u200B Supporter (a) 80%-100% [Ref: 2650]', 'ICT Supporter'],
  ['Support Internship (m/f/d 100%) limited to 12 months', 'Support Internship limited to 12 months'],
  ['2nd Level Supporter (D/F)', '2nd Level Supporter (D/F)'],
  ['(Junior) C++ Developer, 80–100%', '(Junior) C++ Developer'],
  ['Informatiker/-in EFZ, Lehrstart 2027', 'Informatiker/-in EFZ, Lehrstart 2027'],
  ['Consultant SAP S/4HANA (MM/SD) | 100%', 'Consultant SAP S/4HANA (MM/SD)'],
  ['Senior Java Engineer for Cloud Backends 100% (f/m/d) - (Contract through a payroll partner, possible extension)', 'Senior Java Engineer for Cloud Backends'],
  ['Supporter100% (f/m/x/d, hybrid)', 'Supporter (hybrid)'],
  ['Entwickler, 80\u2012100%, Bern (Ref.Nr.: 123)', 'Entwickler, Bern'],
  ['ICT-Supporter / 80-100 % Pensum', 'ICT-Supporter'],
  ['100%', '100%'],
];
const employers: [string, string][] = [
  ['@Example', 'Example'],
  ['CHE003 Example Enterprise GmbH', 'Example Enterprise GmbH'],
  ['C105 Example International SA', 'Example International SA'],
  ['CH | Example Switzerland SA', 'Example Switzerland SA'],
  ['100 Banque Example & Cie', 'Banque Example & Cie'],
  ['Example Karriere Jobs bei Example e-Recruiting Example Schweiz', 'Example'],
  ['Example-Jobs', 'Example'],
  ['Example (member)', 'Example'],
  ['12391 Example AG', 'Example AG'],
  ['360 Example Systems', '360 Example Systems'],
  ['0042', 'Unnamed employer'],
];

test('titles and employer names are tidied for display', async context => {
  const db = new PGlite();
  context.after(() => db.close());
  await db.exec(await readFile('db/019_titles.sql', 'utf8'));
  const shown = async (name: 'radar_title' | 'radar_employer_name', value: string) =>
    (await db.query<{ value: string }>(`SELECT ${name}($1) AS value`, [value])).rows[0].value;
  for (const [stored, expected] of titles) assert.equal(await shown('radar_title', stored), expected, stored);
  for (const [stored, expected] of employers) assert.equal(await shown('radar_employer_name', stored), expected, stored);
});
