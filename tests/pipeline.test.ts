// x28 ingest and cleaning (plan step 4). Synthetic postings only (plan D12): no x28 data in tests.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { canonicalJson, distinctTags, ingestX28 } from '../lib/pipeline/load';
import { stripPii } from '../lib/pipeline/pii';
import { resolveJob, type FamilyInfo, type JobInput, type ResolveConfig } from '../lib/pipeline/resolve';
import { companyAgencyReason, jobAgencyReason } from '../lib/pipeline/rules/agency';
import { findDuplicates } from '../lib/pipeline/rules/duplicates';
import { entryTerms, readEntryTerms, titleSignal } from '../lib/pipeline/rules/entry-level';
import { titleRules } from '../lib/pipeline/rules/it-titles';
import { reapplyRules } from '../lib/pipeline/reapply';
import { isStale, qualityFlags, zurichDate } from '../lib/pipeline/rules/flags';
import { jobLocations } from '../lib/pipeline/rules/locations';
import { htmlToText } from '../lib/sources/html';
import { adaptX28, parseX28Records } from '../lib/sources/x28/adapter';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';
import { normalize } from '../lib/taxonomy/normalize';

test('PII: e-mail addresses and phone numbers are replaced, other numbers stay', () => {
  const contact = [
    'Kontakt: anna.muster@firma.ch oder hr (at) beispiel.ch, Tippfehler: max@firma .ch.',
    'Tel. +41 44 123 45 67, Mobile 079 123 45 67, 0041 58 123 45 67, +41 (0)44 123 45 67,',
    '044/123 45 67, Hotline 0800 800 800, Zentrale+41 58 5 123, Fax +41/ 44-1234567, US +1 (555) 123-4567.',
  ].join('\n');
  const cleaned = stripPii(contact);
  assert.equal(cleaned.emails, 3);
  assert.equal(cleaned.phones, 9);
  assert.doesNotMatch(cleaned.text, /@|\d{3} \d{2} \d{2}/);

  const harmless = "Pensum 80-100%, Start 01.12.2025 oder 01/12/2025, PLZ 8001 Zürich, CHF 90'000 - 110'000, 5+ Jahre, C++ 17, Version 2.0.1, 1990-2000, Ref. 2026/123.";
  assert.deepEqual(stripPii(harmless), { text: harmless, emails: 0, phones: 0 });
});

const posting = (overrides: Record<string, unknown> = {}) => ({
  id: '1001', title: 'Junior Software Engineer (m/w/d)', deleted: false, origin: 'WEBSITE', url: 'https://example.test/1001',
  location: 'Zürich', created: '2026-11-20T09:00:00.000+01:00', updated: '2026-11-30T10:00:00.000+01:00', language: 'de',
  company: {
    id: 501, name: 'Beispiel Informatik AG', uid: 'CHE000000001', recruitmentagency: false,
    size: { id: 57000002, name: 'Kleinunternehmen' },
    metadata: [{ type: 'MARKET', id: '56000002', name: 'National' }, { type: 'INDUSTRY', id: '65000001', name: 'Informatik' }],
  },
  plaincontent: 'Wir suchen dich. Fragen an anna.muster@beispiel.test oder 044 123 45 67.',
  geolocations: [{ country: 'CH', province: 'ZH' }, { country: 'CH', province: 'ZH' }, { country: 'CH', province: 'BE' }],
  workquota: { minimum: 80, maximum: 100 },
  metadata: [
    { type: 'JOB', id: '11001045', name: 'Software-Entwickler', source: 'TITLE', phrase: 'Software Engineer' },
    { type: 'JOB_CLUSTER', id: '1', name: 'Informatiker-Jobs', source: 'TITLE', phrase: 'Software Engineer' },
    { type: 'SKILL', id: '25000001', name: 'PostgreSQL', source: 'CONTENT', phrase: 'PostgreSQL' },
    { type: 'LANGUAGE_SKILL', id: 'de', name: 'Deutsch', source: 'CONTENT', phrase: 'Deutsch', level: 'GOOD' },
    { type: 'LANGUAGE_SKILL', id: 'de', name: 'Deutsch', source: 'CONTENT', phrase: 'Muttersprache Deutsch', level: 'NATIVE' },
    { type: 'LANGUAGE_SKILL', id: 'en', name: 'Englisch', source: 'CONTENT', phrase: 'Englisch', level: 'GOOD' },
    { type: 'UNKNOWN_TYPE', id: '7', name: 'something' },
  ],
  sample: 'junior', seniority: 'JUNIOR',
  ...overrides,
});

test('the adapter flattens an x28 posting and rejects unusable records', () => {
  const adapted = adaptX28(posting({ geolocations: [{ country: 'LI', province: 'Vaduz' }, { country: 'CH', province: 'sg' }], workquota: { minimum: 100, maximum: 80 } }));
  assert.ok(adapted.job);
  const { job } = adapted;
  assert.equal(job.id, 'x28:1001');
  assert.equal(job.company.id, 'x28:501');
  assert.equal(job.company.sizeClass, 'small');
  assert.equal(job.company.market, 'national');
  assert.deepEqual(job.company.industryIds, ['65000001']);
  assert.deepEqual(job.cantons, ['LI', 'SG']);
  assert.equal(job.junior, true);
  assert.equal(job.createdAt, '2026-11-20T08:00:00.000Z');
  assert.deepEqual([job.workloadMin, job.workloadMax], [null, null]);
  assert.deepEqual(job.tags.map(tag => tag.type), ['JOB', 'JOB_CLUSTER', 'SKILL', 'LANGUAGE_SKILL', 'LANGUAGE_SKILL', 'LANGUAGE_SKILL']);
  assert.ok(adapted.warnings.some(warning => /workload/.test(warning)));
  assert.ok(adapted.warnings.some(warning => /UNKNOWN_TYPE/.test(warning)));
  assert.equal(adaptX28(posting({ seniority: null })).job?.junior, null);

  const broken = adaptX28({ id: 'x', title: ' ', created: 'yesterday', company: {} });
  assert.equal(broken.job, null);
  assert.ok(!broken.job && broken.errors.length === 3);

  const languages = distinctTags(job.tags).filter(tag => tag.type === 'LANGUAGE_SKILL');
  assert.deepEqual(languages.map(tag => [tag.id, tag.level]), [['de', 'NATIVE'], ['en', 'GOOD']]);
  assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: null }] }), canonicalJson({ a: [{ c: null, d: 2 }], b: 1 }));
});

// The archive shape: one posting per line, camel-case keys, HTML text, a closing date in the field `deleted`.
const archived = (overrides: Record<string, unknown> = {}) => ({
  id: '2001', origin: 'WEBSITE', source: 'CRAWLER', duplicateGroup: 'group-1', title: 'Service Desk Agent 80-100%', location: 'Bern',
  url: 'https://example.test/2001', content: '<p>Dein Verantwortungsbereich</p><ul><li>Tickets bearbeiten</li><li>Kunden beraten &amp; schulen</li></ul>',
  temporary: false, homeOffice: true, created: '2026-03-02 08:30:00.123 UTC', updated: '2026-03-05 10:00:00 UTC', deleted: '2026-04-01 06:00:00.5 UTC',
  language: 'de',
  company: { id: '601', name: 'Beispiel Service AG', uid: 'CHE000000002', recruitmentAgency: false, size: { id: '57000003', name: 'Mittel' },
    metaData: [{ type: 'MARKET', id: '56000001', name: 'International' }, { type: 'INDUSTRY', id: '65000001', name: 'Informatik' }] },
  workQuota: { minimum: '80', maximum: '100' }, seniority: 'INTERN', educations: [],
  locations: [{ country: 'CH', province: 'BE', district: 'Bern', postalCode: '3000' }, { country: 'LI', province: 'LI', district: 'Vaduz', postalCode: '9490' }],
  metaData: [
    { type: 'JOB', source: 'TITLE', id: '11001045', name: 'IT-Supporter', phrase: 'Service Desk' },
    { type: 'SKILL', source: 'CONTENT', id: '25000001', name: 'Kundenberatung', phrase: 'Kunden beraten' },
    { type: 'EDUCATION', source: 'CONTENT', id: '77001498', name: 'Lehre', phrase: 'Lehre' },
    { type: 'JOB_CLUSTER', source: 'TITLE', id: '15000043', name: 'IT-Support-Jobs', phrase: 'Service Desk' },
  ],
  type: 'JOB_CLUSTER', source_1: 'TITLE', id_1: '15000043', name: 'IT-Support-Jobs', phrase: 'Service Desk',
  ...overrides,
});

test('the adapter reads the archive shape as well: camel-case keys, HTML text, a closing date', () => {
  const adapted = adaptX28(archived());
  assert.ok(adapted.job);
  const { job } = adapted;
  assert.equal(job.id, 'x28:2001');
  assert.equal(job.createdAt, '2026-03-02T08:30:00.123Z');
  assert.equal(job.updatedAt, '2026-03-05T10:00:00.000Z');
  assert.equal(job.deleted, false);
  assert.equal(job.closedAt, '2026-04-01T06:00:00.500Z');
  assert.equal(job.text, 'Dein Verantwortungsbereich\n\n- Tickets bearbeiten\n- Kunden beraten & schulen');
  assert.deepEqual(job.cantons, ['BE', 'LI']);
  assert.deepEqual([job.workloadMin, job.workloadMax], [80, 100]);
  assert.equal(job.company.sizeClass, 'medium');
  assert.equal(job.company.market, 'international');
  assert.deepEqual(job.company.industryIds, ['65000001']);
  assert.equal(job.company.agencyFlag, false);
  assert.equal(job.seniority, 'INTERN');
  assert.deepEqual([job.level, job.junior], ['intern', true], 'an intern is in the junior group');
  assert.deepEqual(job.tags.map(tag => tag.type), ['JOB', 'SKILL', 'JOB_CLUSTER']);
  assert.deepEqual(adapted.warnings, [], 'an EDUCATION tag is skipped without a warning');

  // The language word "undefined" is no language; a true `deleted` still means removed.
  assert.equal(adaptX28(archived({ language: 'undefined' })).job?.language, null);
  const removed = adaptX28(archived({ deleted: true })).job;
  assert.deepEqual([removed?.deleted, removed?.closedAt], [true, null]);
  assert.equal(adaptX28(archived({ deleted: undefined, seniority: 'junior' })).job?.junior, true);
  const unusual = adaptX28(archived({ seniority: 'SENIOR' })).job;
  assert.deepEqual([unusual?.level, unusual?.junior], [null, null], 'an unknown word is no level');
  assert.deepEqual(['TRAINEE', 'ASSISTANT'].map(word => adaptX28(archived({ seniority: word })).job?.level), ['trainee', 'assistant']);
  assert.equal(adaptX28(archived({ deleted: undefined })).job?.closedAt, null);
});

test('an x28 file is a JSON array, an object, one posting or one posting per line', () => {
  const [first, second] = [posting({ id: 'a1' }), posting({ id: 'a2' })];
  assert.deepEqual(parseX28Records(JSON.stringify([first, second])).length, 2);
  assert.equal(parseX28Records(JSON.stringify({ jobs: [first] })).length, 1);
  assert.equal(parseX28Records(JSON.stringify(first)).length, 1);
  const lines = '﻿' + [archived({ id: 'b1' }), archived({ id: 'b2' }), archived({ id: 'b3' })].map(record => JSON.stringify(record)).join('\r\n') + '\r\n\r\n';
  assert.deepEqual(parseX28Records(lines).map(record => (record as { id: string }).id), ['b1', 'b2', 'b3']);
  assert.throws(() => parseX28Records(''), /empty/);
  assert.throws(() => parseX28Records('{"id":"1"}\nnot json'), /Line 2/);
  assert.throws(() => parseX28Records(JSON.stringify({ title: 'no id, no list', other: 1 })), /must hold/);
});

test('HTML text becomes plain text', () => {
  assert.equal(htmlToText('<p>Ein Satz.</p><p>Noch einer&nbsp;mit &Uuml;mlaut &#8211; und &#x41;</p>'), 'Ein Satz.\nNoch einer mit Ümlaut – und A');
  assert.equal(htmlToText('Zeile<br/>Zwei<script>alert(1)</script><ul><li>a</li><li>b</li></ul>'), 'Zeile\nZwei\n- a\n- b');
  assert.equal(htmlToText('a &unknown; b &lt;tag&gt;'), 'a &unknown; b <tag>');
});

test('rules: locations, agencies, duplicates and flags', () => {
  const cantons = new Set(['ZH', 'BE', 'LI']);
  assert.deepEqual(jobLocations(['ZH', 'BE', 'ZH', 'XX'], cantons), {
    rows: [{ canton: 'ZH', n_locations: 2, is_primary: true }, { canton: 'BE', n_locations: 1, is_primary: false }], unknown: ['XX'],
  });

  const lists = { names: ['adecco', 'hays'], phrases: [normalize('im Auftrag unseres Kunden'), normalize('on behalf of our client')] };
  assert.equal(companyAgencyReason({ agencyFlag: true, name: 'Beispiel AG' }, lists), 'source_flag');
  assert.equal(companyAgencyReason({ agencyFlag: false, name: 'Adecco Human Resources AG' }, lists), 'agency_list');
  assert.equal(companyAgencyReason({ agencyFlag: false, name: 'Hayslip Engineering GmbH' }, lists), null);
  assert.equal(jobAgencyReason(null, 'Im Auftrag unseres Kunden, einer Bank in Zürich, suchen wir', lists), 'phrase');
  assert.equal(jobAgencyReason(null, 'Für unsere Kunden entwickeln wir Software.', lists), null);

  const duplicates = findDuplicates([
    { id: 'x28:30', title: 'Data Engineer (m/w/d) 100%', company_id: 'c1', created_at: '2026-03-01T09:00:00Z' },
    { id: 'x28:20', title: 'Data Engineer:in', company_id: 'c1', created_at: '2026-03-01T09:00:00Z' },
    { id: 'x28:100', title: 'Data-Engineer', company_id: 'c1', created_at: '2026-03-01T08:00:00Z' },
    { id: 'x28:40', title: 'Data Engineer', company_id: 'c2', created_at: '2026-03-01T09:00:00Z' },
    // 23:30 UTC is already the next day in Zurich.
    { id: 'x28:50', title: 'Data Engineer', company_id: 'c1', created_at: '2026-03-01T23:30:00Z' },
  ]);
  assert.deepEqual([...duplicates].sort(), [['x28:20', 'x28:100'], ['x28:30', 'x28:100']]);
  assert.equal(zurichDate('2026-03-01T23:30:00Z'), '2026-03-02');

  assert.equal(isStale('2025-12-01T12:00:00Z', '2026-12-01'), false);
  assert.equal(isStale('2025-11-30T12:00:00Z', '2026-12-01'), true);
  assert.deepEqual(qualityFlags({ createdAt: '2020-01-01T00:00:00Z', cantons: 4, postingLanguage: null }, '2026-12-01'),
    ['stale', 'multi_region', 'language_unknown']);
  assert.deepEqual(qualityFlags({ createdAt: '2026-11-01T00:00:00Z', cantons: 0, postingLanguage: 'de' }, '2026-12-01'), ['no_location']);
});

test('entry-level keywords match whole words; a senior keyword wins', async () => {
  const terms = await readEntryTerms();
  assert.equal(titleSignal('Senior Software Engineer (m/w/d)', terms), 'senior');
  assert.equal(titleSignal('Lead Developer', terms), 'senior');
  assert.equal(titleSignal('Junior Lead Developer', terms), 'senior');
  assert.equal(titleSignal('Junior-Projektleiter Gebäudeinformatik', terms), 'entry');
  assert.equal(titleSignal('Projektleiter/in Informatik', terms), null);
  assert.equal(titleSignal('Lehrabgänger/in Informatik EFZ', terms), 'entry');
  assert.equal(titleSignal('Stagiaire développeur·euse', terms), 'entry');
  assert.throws(() => entryTerms([{ term: 'x', kind: 'maybe', where: 'title' }]), /unusable row/);
});

const families: FamilyInfo[] = [
  { id: 'rf:software-developer', is_it: true, catch_all: false, refines: [] },
  { id: 'rf:web-frontend-developer', is_it: true, catch_all: false, refines: [] },
  { id: 'rf:full-stack-developer', is_it: true, catch_all: false, refines: ['rf:software-developer', 'rf:web-frontend-developer'] },
  { id: 'rf:data-engineer', is_it: true, catch_all: false, refines: [] },
  { id: 'rf:other-it', is_it: true, catch_all: true, refines: [] },
  { id: 'rf:non-it', is_it: false, catch_all: true, refines: [] },
];

test('resolve follows the precedence rules of data-model §4', async () => {
  const config: ResolveConfig = { families: new Map(families.map(family => [family.id, family])), entry: await readEntryTerms() };
  const job = (fields: JobInput['fields'], extra: Partial<JobInput> = {}): JobInput =>
    ({ id: 'x28:1', title: 'Software Engineer', text: null, fields, candidates: [], ...extra });
  const value = (x28: unknown, ai: unknown = null, manual: unknown = null) => ({ source_value: x28, ai_value: ai, manual_value: manual });

  // Nothing known: IT by rule, Other IT, entry level unknown.
  let result = resolveJob(job({ posting_language: value('cy') }), config);
  assert.deepEqual(result.fields.is_it, { resolved_value: true, resolved_origin: 'rule', status: 'none' });
  assert.deepEqual(result.fields.role_family, { resolved_value: 'rf:other-it', resolved_origin: 'rule', status: 'none' });
  assert.deepEqual(result.fields.entry_level, { resolved_value: null, resolved_origin: 'none', status: 'none' });
  assert.deepEqual(result.fields.posting_language, { resolved_value: null, resolved_origin: 'none', status: 'none' });
  assert.deepEqual(result.issues, []);

  // A family that refines the x28 family wins without an issue; an unrelated one is a conflict the AI wins.
  result = resolveJob(job({ is_it: value(true, true), role_family: value('rf:software-developer', 'rf:full-stack-developer') }), config);
  assert.deepEqual(result.fields.role_family, { resolved_value: 'rf:full-stack-developer', resolved_origin: 'ai', status: 'refined' });
  assert.deepEqual(result.issues, []);
  result = resolveJob(job({ role_family: value('rf:other-it', 'rf:data-engineer') }), config);
  assert.equal(result.fields.role_family.status, 'refined');
  result = resolveJob(job({ role_family: value('rf:software-developer', 'rf:data-engineer') }), config);
  assert.deepEqual(result.fields.role_family, { resolved_value: 'rf:data-engineer', resolved_origin: 'ai', status: 'conflict' });
  assert.deepEqual(result.issues.map(issue => [issue.kind, issue.field]), [['conflict', 'role_family']]);
  result = resolveJob(job({ role_family: value('rf:software-developer', 'rf:data-engineer', 'rf:data-engineer') }), config);
  assert.equal(result.fields.role_family.resolved_origin, 'manual');
  assert.deepEqual(result.issues, []);

  // A title the team has decided on stays IT when the AI says no, with no conflict left; a value set by hand still wins.
  const decided: ResolveConfig = { ...config, titles: titleRules([{ kind: 'always_it', match: 'stem', term: 'mediamati' }]) };
  const apprentice = { title: 'Lehrstelle Mediamatiker/in EFZ' };
  result = resolveJob(job({ is_it: value(null, false), role_family: value(null, 'rf:non-it') }, apprentice), decided);
  assert.deepEqual(result.fields.is_it, { resolved_value: true, resolved_origin: 'rule', status: 'refined' });
  assert.equal(result.fields.role_family.resolved_value, 'rf:other-it');
  assert.deepEqual(result.issues, []);
  result = resolveJob(job({ is_it: value(null, false, false) }, apprentice), decided);
  assert.equal(result.fields.is_it.resolved_value, false);

  // x28 says non-IT, the AI says IT: the AI wins, the family is the AI's, and the IT status is the one issue.
  result = resolveJob(job({ is_it: value(false, true), role_family: value('rf:non-it', 'rf:data-engineer') }), config);
  assert.deepEqual(result.fields.is_it, { resolved_value: true, resolved_origin: 'ai', status: 'conflict' });
  assert.deepEqual(result.fields.role_family, { resolved_value: 'rf:data-engineer', resolved_origin: 'ai', status: 'ai_only' });
  assert.deepEqual(result.issues.map(issue => issue.field), ['is_it']);
  // x28 says IT, the AI says non-IT: the AI wins and the family becomes non-IT.
  result = resolveJob(job({ is_it: value(true, false), role_family: value('rf:data-engineer', 'rf:non-it') }), config);
  assert.deepEqual(result.fields.is_it, { resolved_value: false, resolved_origin: 'ai', status: 'conflict' });
  assert.equal(result.fields.role_family.resolved_value, 'rf:non-it');

  // The occupation follows the AI's family when another JOB tag has it.
  result = resolveJob(job({ role_family: value('rf:other-it', 'rf:data-engineer') }, {
    candidates: [{ occupation_id: 'esco:a', family_id: 'rf:other-it' }, { occupation_id: 'esco:b', family_id: 'rf:data-engineer' }],
  }), config);
  assert.equal(result.fields.occupation.resolved_value, 'esco:b');

  // Entry level: experience ≥ 3 overrides x28 JUNIOR with a consistency issue only; a senior title beats x28.
  result = resolveJob(job({ entry_level: value(true), experience_min_years: value(null, 4) }), config);
  assert.deepEqual(result.fields.entry_level, { resolved_value: false, resolved_origin: 'rule', status: 'conflict' });
  assert.deepEqual(result.issues.map(issue => [issue.kind, issue.field]), [['consistency', 'entry_level']]);
  result = resolveJob(job({ entry_level: value(true) }, { title: 'Senior Developer' }), config);
  assert.deepEqual(result.fields.entry_level, { resolved_value: false, resolved_origin: 'rule', status: 'conflict' });
  assert.deepEqual(result.issues.map(issue => [issue.kind, issue.field]), [['conflict', 'entry_level']]);
  result = resolveJob(job({}, { title: 'Junior Developer' }), config);
  assert.deepEqual(result.fields.entry_level, { resolved_value: true, resolved_origin: 'rule', status: 'none' });
  result = resolveJob(job({}, { text: 'Lehrabgänger/innen sind willkommen.' }), config);
  assert.equal(result.fields.entry_level.resolved_value, true);
  result = resolveJob(job({ entry_level: value(true, false) }), config);
  assert.deepEqual(result.fields.entry_level, { resolved_value: false, resolved_origin: 'ai', status: 'conflict' });
  result = resolveJob(job({ entry_level: value(true, false, true) }, { title: 'Senior Developer' }), config);
  assert.deepEqual(result.fields.entry_level, { resolved_value: true, resolved_origin: 'manual', status: 'conflict' });
  assert.deepEqual(result.issues, []);

  // Seniority: the finer label follows the entry level; a person's value wins; no label and no entry level means unknown.
  const level = (fields: JobInput['fields'], extra: Partial<JobInput> = {}) => {
    const { value, origin } = (() => { const f = resolveJob(job(fields, extra), config).fields.seniority; return { value: f.resolved_value, origin: f.resolved_origin }; })();
    return [value, origin];
  };
  assert.deepEqual(level({}), [null, 'none']);
  assert.deepEqual(level({ seniority: value('intern') }), ['intern', 'source']);
  assert.deepEqual(level({ seniority: value('intern', 'trainee') }), ['trainee', 'ai']);
  assert.deepEqual(level({ seniority: value('intern', 'trainee', 'senior') }), ['senior', 'manual']);
  // An entry level says junior, even over an AI "mid"; the label stays when it is already in the junior group.
  assert.deepEqual(level({ entry_level: value(true), seniority: value(null, 'mid') }), ['junior', 'rule']);
  assert.deepEqual(level({ entry_level: value(true), seniority: value(null, 'trainee') }), ['trainee', 'ai']);
  assert.deepEqual(level({ entry_level: value(true) }), ['junior', 'rule']);
  // Not entry level: a junior-group label gives way to mid, or to senior when the title says so.
  assert.deepEqual(level({ entry_level: value(null, false), seniority: value('intern') }), ['mid', 'rule']);
  assert.deepEqual(level({ entry_level: value(null, false), seniority: value('intern') }, { title: 'Senior Developer' }), ['senior', 'rule']);
  assert.deepEqual(level({ entry_level: value(null, false), seniority: value(null, 'lead') }), ['lead', 'ai']);
});

test('x28 ingest: raw layer, cleaning, rules and star tables; re-runs add nothing', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-pipeline-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();

  await assert.rejects(ingestX28(db, [posting()], { input: 'sample.json' }), /Reference data is missing/);
  await loadCatalogues(db, await readCatalogues());
  // Two synthetic ESCO occupations, their families, and a tag map for one JOB, one SKILL and the non-IT JOB.
  await db.query(`INSERT INTO radar_occupations(id, uri, label_en) VALUES
    ('esco:occ-dev', 'http://data.europa.eu/esco/occupation/occ-dev', 'software developer'),
    ('esco:occ-car', 'http://data.europa.eu/esco/occupation/occ-car', 'car mechanic')`);
  await db.query(`INSERT INTO radar_role_family_members(family_id, occupation_id) VALUES
    ('rf:software-developer', 'esco:occ-dev'), ('rf:non-it', 'esco:occ-car')`);
  await db.query(`INSERT INTO radar_source_tag_map(source, tag_type, tag_id, tag_label, concept_type, concept_id, method, confidence, reviewed) VALUES
    ('x28', 'JOB', '11001045', 'Software-Entwickler', 'occupation', 'esco:occ-dev', 'manual', 1, true),
    ('x28', 'JOB', '11009999', 'Automechaniker', 'occupation', 'esco:occ-car', 'manual', 1, true),
    ('x28', 'SKILL', '25000001', 'PostgreSQL', 'skill', 'tech:postgresql', 'manual', 1, true)`);

  const records = [
    posting(),
    // Same title after normalisation, same company and Zurich day, later and with a higher id: a duplicate.
    posting({ id: '1002', title: 'Junior Software Engineer (w/m/d) 80-100%', created: '2026-11-20T15:00:00.000+01:00' }),
    // Non-IT, no location, an unknown posting language, general sample.
    posting({ id: '1003', title: 'Fachperson Fahrzeugtechnik', language: 'cy', seniority: null, sample: 'general', geolocations: [],
      metadata: [{ type: 'JOB', id: '11009999', name: 'Automechaniker', source: 'TITLE', phrase: 'Automechaniker' }] }),
    // Agency by phrase, five cantons including Liechtenstein, two years old.
    posting({ id: '1004', title: 'Data Engineer', created: '2024-10-01T10:00:00.000+02:00', seniority: null, sample: 'general',
      company: { id: 502, name: 'Talent Partner GmbH', recruitmentagency: false },
      plaincontent: 'Im Auftrag unseres Kunden suchen wir eine:n Data Engineer.',
      geolocations: ['ZH', 'BE', 'SG', 'AG'].map(province => ({ country: 'CH', province })).concat([{ country: 'LI', province: 'Vaduz' }]) }),
    // An agency by x28 flag, and a senior title against x28 JUNIOR.
    posting({ id: '1005', title: 'Senior Developer', company: { id: 503, name: 'Personal Express AG', recruitmentagency: true } }),
    { id: 'broken', title: '' },
  ];

  const first = await ingestX28(db, records, { input: 'C:/private/x28.json' });
  assert.equal(first.report.as_of, '2026-11-30');
  assert.equal(first.report.invalid, 1);
  assert.deepEqual(first.report.jobs, { loaded: 5, new: 5, updated: 0, skipped_older: 0 });
  assert.deepEqual(first.report.raw, { new: 5, unchanged: 0 });
  assert.deepEqual(first.report.pii, { texts_with_email: 4, texts_with_phone: 4, emails: 4, phones: 4 });
  const summary = first.report.summary;
  assert.equal(summary.jobs, 5);
  assert.equal(summary.universe, 3);
  assert.deepEqual(summary.excluded, { deleted: 0, duplicate: 1, non_it: 1, marked: 0 });
  assert.deepEqual(summary.flags, { stale: 1, multi_region: 1, no_location: 1, language_unknown: 1 });
  assert.deepEqual(summary.via_agency, { total: 2, source_flag: 1, agency_list: 0, phrase: 1 });
  assert.equal(summary.with_occupation, 5);

  const run = (await db.query<{ input: string; status: string; as_of: string }>('SELECT input, status, as_of FROM radar_pipeline_runs WHERE id = $1', [first.runId])).rows[0];
  assert.deepEqual(run, { input: 'x28.json', status: 'ok', as_of: '2026-11-30' });

  const jobs = new Map((await db.query<{ id: string; duplicate_of: string | null; is_it: boolean; role_family_id: string; occupation_id: string | null;
    is_entry_level: boolean | null; posting_language: string | null; text_clean: string | null; first_seen: string }>(
    'SELECT id, duplicate_of, is_it, role_family_id, occupation_id, is_entry_level, posting_language, text_clean, first_seen FROM radar_jobs')).rows
    .map(row => [row.id, row]));
  const a = jobs.get('x28:1001')!;
  assert.equal(jobs.get('x28:1002')!.duplicate_of, 'x28:1001');
  assert.deepEqual([a.is_it, a.role_family_id, a.occupation_id, a.is_entry_level, a.posting_language], [true, 'rf:software-developer', 'esco:occ-dev', true, 'de']);
  assert.equal(a.first_seen, '2026-11-30');
  assert.match(a.text_clean!, /\[EMAIL\] oder \[PHONE\]/);
  assert.deepEqual([jobs.get('x28:1003')!.is_it, jobs.get('x28:1003')!.role_family_id, jobs.get('x28:1003')!.posting_language], [false, 'rf:non-it', null]);
  assert.equal(jobs.get('x28:1005')!.is_entry_level, false);

  const raw = (await db.query<{ payload: { plaincontent: string } }>("SELECT payload FROM radar_raw_records WHERE external_id = '1001'")).rows[0];
  assert.match(raw.payload.plaincontent, /anna\.muster@beispiel\.test/, 'the raw layer keeps the original');
  const universe = (await db.query<Record<string, unknown>>('SELECT * FROM radar_universe')).rows;
  assert.deepEqual(universe.map(row => row.id).sort(), ['x28:1001', 'x28:1004', 'x28:1005']);
  assert.ok(universe.every(row => !('text_clean' in row)));

  const locations = (await db.query("SELECT canton, n_locations, is_primary FROM radar_job_locations WHERE job_id = 'x28:1001' ORDER BY canton")).rows;
  assert.deepEqual(locations, [{ canton: 'BE', n_locations: 1, is_primary: false }, { canton: 'ZH', n_locations: 2, is_primary: true }]);
  const languages = (await db.query("SELECT language, min_level, requirement, origin FROM radar_job_languages WHERE job_id = 'x28:1001' ORDER BY language")).rows;
  assert.deepEqual(languages, [
    { language: 'de', min_level: 'C2', requirement: 'unknown', origin: 'source' },
    { language: 'en', min_level: 'B2', requirement: 'unknown', origin: 'source' },
  ]);
  const skills = (await db.query("SELECT skill_id, origin, evidence, inferred_from FROM radar_job_skills WHERE job_id = 'x28:1001' ORDER BY origin, skill_id")).rows;
  assert.deepEqual(skills, [
    { skill_id: 'tech:cat-databases', origin: 'inferred', evidence: null, inferred_from: ['tech:postgresql'] },
    { skill_id: 'tech:sql', origin: 'inferred', evidence: null, inferred_from: ['tech:postgresql'] },
    { skill_id: 'tech:postgresql', origin: 'source', evidence: 'PostgreSQL', inferred_from: null },
  ]);
  const company = (await db.query<{ is_agency: boolean; size_class: string; market: string }>("SELECT is_agency, size_class, market FROM radar_companies WHERE id = 'x28:501'")).rows[0];
  assert.deepEqual(company, { is_agency: false, size_class: 'small', market: 'national' });
  const issues = (await db.query("SELECT job_id, kind, field FROM radar_issues WHERE status = 'open'")).rows;
  assert.deepEqual(issues, [{ job_id: 'x28:1005', kind: 'conflict', field: 'entry_level' }]);

  // A name added to the agency list reaches the stored jobs without a new load; the source's own flag stays.
  await db.query("INSERT INTO radar_agencies(id, name, name_norm) VALUES ('talent-partner', 'Talent Partner', 'talent partner')");
  const applied = await reapplyRules(db);
  assert.deepEqual([applied.agency_companies_changed, applied.agency_jobs_changed], [1, 1]);
  const reasons = (await db.query("SELECT id, agency_reason FROM radar_jobs WHERE via_agency ORDER BY id")).rows;
  assert.deepEqual(reasons, [{ id: 'x28:1004', agency_reason: 'agency_list' }, { id: 'x28:1005', agency_reason: 'source_flag' }]);
  assert.equal((await reapplyRules(db)).agency_jobs_changed, 0);
  const fields = (await db.query("SELECT source_value, resolved_value, resolved_origin, status FROM radar_job_fields WHERE job_id = 'x28:1005' AND field = 'entry_level'")).rows;
  assert.deepEqual(fields, [{ source_value: true, resolved_value: false, resolved_origin: 'rule', status: 'conflict' }]);

  // The same file again: nothing new anywhere.
  const counts = async () => Object.fromEntries(await Promise.all(
    ['radar_raw_records', 'radar_jobs', 'radar_companies', 'radar_job_locations', 'radar_job_tags', 'radar_job_skills', 'radar_job_languages', 'radar_job_fields', 'radar_issues']
      .map(async table => [table, (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n])));
  const before = await counts();
  const second = await ingestX28(db, records, { input: 'x28.json' });
  assert.deepEqual(second.report.jobs, { loaded: 5, new: 0, updated: 5, skipped_older: 0 });
  assert.deepEqual(second.report.raw, { new: 0, unchanged: 5 });
  assert.deepEqual(await counts(), before);

  // A newer version of one posting replaces it; an older version of another is ignored but still seen.
  const third = await ingestX28(db, [
    posting({ title: 'Junior Software Developer', updated: '2026-12-05T08:00:00.000+01:00', seniority: null,
      metadata: [{ type: 'LANGUAGE_SKILL', id: 'fr', name: 'Französisch', source: 'CONTENT', phrase: 'Französisch', level: 'GOOD' }] }),
    posting({ id: '1004', title: 'Old title', updated: '2026-01-01T08:00:00.000+01:00' }),
  ], { input: 'x28-later.json' });
  assert.equal(third.report.as_of, '2026-12-05');
  assert.deepEqual(third.report.jobs, { loaded: 2, new: 0, updated: 1, skipped_older: 1 });
  assert.deepEqual(third.report.raw, { new: 2, unchanged: 0 });
  const later = (await db.query<{ id: string; title: string; last_seen: string; occupation_id: string | null; is_entry_level: boolean | null }>(
    "SELECT id, title, last_seen, occupation_id, is_entry_level FROM radar_jobs WHERE id IN ('x28:1001', 'x28:1004') ORDER BY id")).rows;
  assert.deepEqual(later, [
    { id: 'x28:1001', title: 'Junior Software Developer', last_seen: '2026-12-05', occupation_id: null, is_entry_level: true },
    { id: 'x28:1004', title: 'Data Engineer', last_seen: '2026-12-05', occupation_id: 'esco:occ-dev', is_entry_level: null },
  ]);
  assert.deepEqual((await db.query("SELECT language FROM radar_job_languages WHERE job_id = 'x28:1001'")).rows, [{ language: 'fr' }]);
  // The title change ends the duplicate pair.
  assert.equal((await db.query<{ duplicate_of: string | null }>("SELECT duplicate_of FROM radar_jobs WHERE id = 'x28:1002'")).rows[0].duplicate_of, null);
});
