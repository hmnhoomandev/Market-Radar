import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { infer, mapRows, parseFile } from '../lib/imports';

test('supplier JSON removes envelope credentials and preserves evidence and date basis', async () => {
  const payload = { token:'fixture-token', jobs:[
    { id:'j1', title:'Example Controller', company:{name:'Fictional AG'}, created:'2026-04-01', plaincontent:'Teamwork with Power BI', geolocations:[{country:'CH',province:'VD'}], metadata:[{type:'SKILL',name:'Excel'}] },
    { id:'j2', deleted:true },
  ] };
  const rows = await parseFile(new File([JSON.stringify(payload)],'fixture.json'));
  const clean = mapRows(rows,infer(Object.keys(rows[0].cells)),'Sample')[0].posting!;
  assert.equal(rows.length,1);
  assert.deepEqual(clean.locations,['VD']);
  assert.equal(clean.indicators?.dateBasis,'Supplier creation timestamp');
  assert.deepEqual(clean.skills.map(skill => skill.name),['Excel','Power BI','Teamwork']);
  assert.doesNotMatch(JSON.stringify(rows),/fixture-token/);
  assert.doesNotMatch(JSON.stringify(clean),/Teamwork with Power BI/);
});

test('supplier workbook skips preamble, excludes personal fields and keeps worksite separate from headquarters', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Synthetic');
  sheet.addRow(['Export preamble']);
  sheet.getRow(5).values = ['Position','Position-ID','Erscheinungstag','Unternehmen','Bundesland/Kanton','Einsatzort','Vorname - AP Anzeige'];
  sheet.getRow(6).values = ['Controller','A1',new Date('2026-04-01T00:00:00Z'),'Fictional AG','Zürich','1200 Genève','Fixture-contact'];
  const rows = await parseFile(new File([await book.xlsx.writeBuffer()],'fixture.xlsx'));
  const clean = mapRows(rows,infer(Object.keys(rows[0].cells)),'Sample')[0].posting!;
  assert.match(rows[0].reference,/row 6$/);
  assert.deepEqual(clean.locations,['GE']);
  assert.equal(clean.indicators?.employerCanton,'Zürich');
  assert.doesNotMatch(JSON.stringify(rows),/Fixture-contact/);
});
