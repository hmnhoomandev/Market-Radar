// Uploaded files (lib/sources/file): Excel without a library, JSON as a table or as an x28 export, and nothing around the
// postings kept. Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { closeDatabase, database } from '../lib/data/db';
import { planCsv } from '../lib/pipeline/csv-ingest';
import { loadUpload, reviewFile } from '../lib/pipeline/upload-review';
import { readUpload, storeUpload } from '../lib/pipeline/uploads';
import { readCsvTable } from '../lib/sources/csv/adapter';
import { readDataFile } from '../lib/sources/file/read';
import { readXlsx } from '../lib/sources/file/xlsx';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

/** A zip as Excel writes one, each part compressed. Checksums are left zero: the reader does not use them. */
function zip(parts: Record<string, string>) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(parts)) {
    const data = deflateRawSync(Buffer.from(text));
    const label = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, label, data);
    central.push(entry, label);
    offset += 30 + label.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(parts).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const workbook = () => zip({
  'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Empty" sheetId="1" r:id="rId1"/><sheet name="Jobs" sheetId="2" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>Titel</t></si><si><t>Firma</t></si><si><t>Datum</t></si><si><t>Pensum</t></si><si><r><t>Junior </t></r><r><t>Developer &amp; Tester</t></r></si></sst>',
  'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="9"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>',
  'xl/worksheets/sheet2.xml': '<x:worksheet xmlns:x="x"><x:sheetData>'
    + '<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c><x:c r="C1" t="s"><x:v>2</x:v></x:c><x:c r="D1" t="s"><x:v>3</x:v></x:c></x:row>'
    + '<x:row r="2"><x:c r="A2" t="s"><x:v>4</x:v></x:c><x:c r="B2" t="inlineStr"><x:is><x:t>Fiktiv AG, Bern</x:t></x:is></x:c><x:c r="C2" s="1"><x:v>46086</x:v></x:c><x:c r="D2" s="2"><x:v>0.8</x:v></x:c></x:row>'
    + '<x:row r="3"/><x:row r="4"><x:c r="A4" t="str"><x:v>Analyst</x:v></x:c><x:c r="C4" s="1"><x:v>46357.5</x:v></x:c><x:c r="D4"/></x:row>'
    + '</x:sheetData></x:worksheet>',
});

test('an Excel workbook: the first sheet with rows, shared text, dates and percentages', () => {
  assert.deepEqual(readXlsx(workbook()), [
    ['Titel', 'Firma', 'Datum', 'Pensum'],
    ['Junior Developer & Tester', 'Fiktiv AG, Bern', '2026-03-05', '80%'],
    ['Analyst', '', '2026-12-01T12:00:00Z', ''],
  ]);
  assert.throws(() => readXlsx(Buffer.from('PK not a zip at all, only the first letters of one')), /XLSX/);
  const file = readDataFile('jobs.xlsx', workbook());
  assert.equal(file.format, 'table');
  assert.deepEqual(readCsvTable(file.content, file.delimiter!).rows[0], { Titel: 'Junior Developer & Tester', Firma: 'Fiktiv AG, Bern', Datum: '2026-03-05', Pensum: '80%' });
  assert.throws(() => readDataFile('old.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0])), /\.xlsx or CSV/);
});

test('JSON becomes a table: nested names, lists side by side, plain text, no secrets', () => {
  const file = readDataFile('provider.json', Buffer.from(JSON.stringify({
    sessionToken: 'never-kept',
    meta: { page: 1 },
    data: { results: [
      { title: 'Developer', company: { name: 'Fiktiv AG', apiKey: 'never-kept' }, places: [{ city: 'Bern' }, { city: 'Zürich' }], text: '<p>Hallo</p><ul><li>Python</li></ul>', authToken: 'never-kept' },
      { title: 'Tester', company: { name: 'Beispiel GmbH' }, places: [] },
    ] },
  })));
  assert.equal(file.format, 'table');
  assert.doesNotMatch(file.content, /never-kept/);
  const table = readCsvTable(file.content, file.delimiter!);
  assert.deepEqual(table.headers, ['title', 'company.name', 'places.city', 'text']);
  assert.equal(table.rows[0]['places.city'], 'Bern | Zürich');
  assert.match(table.rows[0].text, /Hallo[\s\S]*- Python/);
  // One posting per line reads the same way, and so does "Unicode text" from Excel.
  assert.deepEqual(readCsvTable(readDataFile('a.jsonl', Buffer.from('{"title":"A"}\n{"title":"B"}')).content, ',').rows.map(row => row.title), ['A', 'B']);
  const unicode = readDataFile('a.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Titel\tOrt\nEntwickler\tZürich', 'utf16le')]));
  assert.deepEqual([unicode.delimiter, readCsvTable(unicode.content, '\t').rows[0].Ort], ['\t', 'Zürich']);
});

const x28 = (n: number) => ({
  id: String(n), title: `Software Developer ${n}`, created: '2026-11-20T09:00:00.000Z', company: { id: n, name: `Firma ${n} AG` },
  plaincontent: Array.from({ length: 60 }, (_, index) => `x${n}w${index}`).join(' '), geolocations: [{ country: 'CH', province: 'ZH' }], metadata: [],
});

test('an x28 export is recognised, keeps only its postings and loads as x28; a table loads as its source', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-file-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  await loadCatalogues(db, await readCatalogues());

  const file = readDataFile('export.json', Buffer.from(JSON.stringify({ token: 'never-kept', jobs: [x28(1), x28(2)] })));
  assert.deepEqual([file.format, file.delimiter], ['x28', null]);
  assert.doesNotMatch(file.content, /never-kept/);
  const lines = readDataFile('export.jsonl', Buffer.from([{ token: 'never-kept' }, x28(1), x28(2)].map(item => JSON.stringify(item)).join('\n')));
  assert.doesNotMatch(lines.content, /never-kept/);

  const id = await storeUpload(db, { source: 'x28', name: 'x28', itOnly: false, fileName: 'export.json', ...file });
  const upload = (await readUpload(db, id))!;
  const review = await reviewFile(db, upload);
  assert.deepEqual([review.plan, review.error, review.preview?.report.new], [null, null, 2]);
  assert.equal(await loadUpload(db, upload, null), 2);
  assert.equal(await loadUpload(db, upload, null), 0, 'the same file again adds nothing');

  const other = readDataFile('jobs.json', Buffer.from(JSON.stringify([{ title: 'Web Developer', company: 'Andere AG', date: '2026-11-20', description: 'Kurz' }])));
  const plan = await planCsv(db, other.content, { source: 'neu', delimiter: other.delimiter! });
  assert.deepEqual(plan.missing, []);
  const second = (await readUpload(db, await storeUpload(db, { source: 'neu', name: 'Neu', itOnly: true, fileName: 'jobs.json', ...other })))!;
  assert.equal(await loadUpload(db, second, plan), 1);
  assert.deepEqual((await db.query<{ source: string; n: number }>('SELECT source, count(*)::int AS n FROM radar_jobs GROUP BY source ORDER BY source')).rows,
    [{ source: 'neu', n: 1 }, { source: 'x28', n: 2 }]);
});
