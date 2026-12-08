import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import { infer, mapRows, parseFile } from '../lib/imports';
import { changeRecord, createRun, importPreview, publishedPostings, saveSource, stageImport, studioData } from '../lib/records';
import { digestChange, digestList } from '../lib/digests';
import { closeDatabase } from '../lib/db';
import { editorialChange, editorialRows } from '../lib/editorial';

function form(fields: Record<string,string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key,value);
  return data;
}

test('multilingual workbook sheets preserve mapping and row evidence', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Romandie');
  sheet.addRows([['Titre','Employeur','Date de publication','Compétences'], ['Analyste', 'Fictional Group', '29.11.2026','Excel:Required; Accessibilité:Used']]);
  const second = workbook.addWorksheet('Zürich');
  second.addRows([['Titel','Arbeitgeber','Datum'], ['Entwicklerin','Fictional Labs',new Date('2026-11-30')]]);
  const data = await workbook.xlsx.writeBuffer();
  const input = await parseFile(new File([data], 'sample.xlsx'));
  assert.equal(input.length, 2);
  assert.equal(input[1].reference, 'Zürich, row 2');
  const french = mapRows(input.slice(0,1), infer(Object.keys(input[0].cells)), 'fixture')[0];
  assert.equal(french.posting?.date, '2026-11-29');
  assert.equal(french.posting?.skills[1].name, 'Accessibility');
  const german = mapRows(input.slice(1), infer(Object.keys(input[1].cells)), 'fixture')[0];
  assert.equal(german.posting?.date, '2026-11-30');
});

test('persistent review preserves edits across reimport and keeps real records isolated', async context => {
  context.after(closeDatabase);
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-test-'));
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = join(directory, 'postgres');
  process.env.PRIVATE_ASSET_DIR = join(directory, 'assets');
  await saveSource(form({ label:'Fictional Partner', dataset:'real', rights:'approved', enabled:'on', mode:'upload', cadence:'manual' }));
  const source = (await studioData()).sources[0];
  await saveSource(form({ id:source.id, label:'Fictional Partner Updated', dataset:'demo', rights:'approved', enabled:'on', mode:'upload', cadence:'weekly' }));
  const current = (await studioData()).sources[0];
  assert.equal(current.dataset, 'real');
  assert.equal(current.cadence,'weekly');
  const input = new File(['Titre;Employeur;Date de publication;Compétences\nContrôleur;Fictional Group;29.11.2026;Excel:Required\nContrôleur;Fictional Group;29.11.2026;Excel:Required\nInvalid;Fictional Group;31.11.2026;SQL'], 'fixture.csv');
  const run = await createRun(source.id, input);
  assert.deepEqual((await importPreview(run))?.rows.map(row => row.state), ['New','Duplicate in upload','Rejected']);
  await stageImport(run);
  await stageImport(run);
  const [posting] = (await studioData()).postings;
  assert.equal((await publishedPostings('real')).length, 0);
  await changeRecord('real',posting.id,'edit',form({ title:'Corrected controller', role:'Financial Controller', industry:'Financial services' }));
  await changeRecord('real',posting.id,'publish',new FormData());
  assert.equal((await publishedPostings('real'))[0].title,'Corrected controller');
  assert.equal((await publishedPostings('demo')).length,1000);
  const repeat = await createRun(source.id,input);
  assert.equal((await importPreview(repeat))?.rows[0].state,'Review correction');
  await stageImport(repeat);
  assert.equal((await studioData()).postings.length,1);
  assert.equal((await publishedPostings('real'))[0].title,'Corrected controller');
  const json = await createRun(source.id,new File(['[{"title":"Role","employer":"Fictional","date":"2026-11-30"}]'],'sample.json'));
  assert.equal((await importPreview(json))?.rows[0].state,'New');
  const asset = await createRun(source.id,new File(['%PDF-1.7'],'sample.pdf'));
  assert.equal((await importPreview(asset))?.run.status,'asset only');
  const digest = await digestChange(form({ label:'Test digest', timezone:'Europe/Zurich', frequency:'weekly' }));
  await digestChange(form({ id:digest, action:'test' }));
  await digestChange(form({ id:digest, action:'test' }));
  assert.equal((await digestList()).deliveries.length,1);
  await editorialChange(form({ id:'test-policy', title:'Synthetic verification only', category:'regulation', geography:'Switzerland', period:'2026', explanation:'Fixture', reference:'https://www.fedlex.admin.ch/' }));
  assert.equal((await editorialRows(false)).length,0);
  await editorialChange(form({ id:'test-policy', action:'publish' }));
  assert.equal((await editorialRows(false)).length,1);
  await editorialChange(form({ id:'test-policy', action:'archive' }));
  assert.equal((await editorialRows(false)).length,0);
});
