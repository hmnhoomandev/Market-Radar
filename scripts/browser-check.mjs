import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = process.env.RADAR_TEST_URL;
const password = process.env.RADAR_TEST_EDITOR_PASSWORD;
if (!base || !password || new URL(base).hostname !== '127.0.0.1') {
  throw new Error('Use an isolated loopback fixture server and set RADAR_TEST_URL and RADAR_TEST_EDITOR_PASSWORD.');
}
const browser = await chromium.launch({ executablePath: process.env.RADAR_CHROME_PATH, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(base + '/skills?skill=Excel&skill=Power+BI&match=all');
  await page.getByRole('link', { name: /Marketing Operations Specialist/ }).first().waitFor();
  await page.goto(base + '/roles?role=AI+Engineer');
  await page.getByRole('link', { name: /Python/ }).first().waitFor();
  await page.locator('tbody a').first().click();
  await page.getByText('Posting evidence').waitFor();
  await page.getByRole('link', { name: 'Back to results' }).click();
  await page.waitForURL(/\/roles\?/);
  assert.equal(new URL(page.url()).searchParams.get('role'), 'AI Engineer');
  assert.equal((await page.request.get(base + '/export?dataset=real')).status(), 403);
  assert.equal((await page.request.get(base + '/studio/asset?id=unknown')).status(), 403);

  await page.goto(base + '/studio');
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('Source catalogue').waitFor();
  await page.getByText('Add a source', { exact: true }).click();
  const source = page.locator('#sources details').first();
  await source.locator('input[name=label]').fill('Fictional Chrome Verification');
  await source.locator('select[name=dataset]').selectOption('real');
  await source.locator('select[name=rights]').selectOption('approved');
  await source.getByRole('button', { name: 'Add source' }).click();

  const upload = page.locator('#import');
  await upload.locator('select[name=source]').selectOption({ label: 'Fictional Chrome Verification (real)' });
  const csv = Buffer.from('Titel;Arbeitgeber;Datum;Kompetenzen\nController;Fictional Browser Lab;30.11.2026;Excel:Required');
  await upload.locator('input[type=file]').setInputFiles({ name: 'multilingual.csv', mimeType: 'text/csv', buffer: csv });
  await upload.getByRole('button', { name: 'Preview import' }).click();
  await page.getByRole('button', { name: 'Send valid rows for review' }).click();
  const cleanLink = page.getByRole('link', { name: 'Download distinct clean candidates' });
  await cleanLink.waitFor();
  const cleanExport = await page.request.get(new URL((await cleanLink.getAttribute('href')), page.url()).href);
  assert.equal(cleanExport.status(), 200);
  assert.equal((await cleanExport.json()).length, 1);
  const review = page.locator('#review');
  await review.locator('summary').first().click();
  await review.locator('input[name=title]').fill('Corrected Browser Posting');
  await review.getByRole('button', { name: 'Save correction' }).click();
  await review.getByText('Corrected Browser Posting').waitFor();
  await review.locator('summary').first().click();
  await review.getByRole('button', { name: 'Publish saved record' }).click();
  await review.locator('td').filter({ hasText: /^published/ }).waitFor();
  await page.goto(base + '/roles?dataset=real');
  await page.getByRole('link', { name: 'Corrected Browser Posting' }).waitFor();
  await page.getByRole('img', { name: 'Powercoders' }).waitFor();
  assert.ok(await page.getByRole('img', { name: 'Powercoders' }).evaluate(img => img.complete && img.naturalWidth > 0));
  await page.goto(base + '/studio');
  const batch = page.locator('#batch-edits');
  await batch.locator('select[name=source]').selectOption({ label:'Fictional Chrome Verification (real)' });
  await batch.locator('input[name=value]').fill('Financial services');
  await batch.getByRole('button', { name:'Preview batch' }).click();
  await batch.getByRole('heading', { name:/1 corrections/ }).waitFor();
  await batch.getByRole('button', { name:'Save corrections for review' }).click();
  await batch.getByRole('status').getByText('Corrections saved for review.').waitFor();
  if (process.env.RADAR_TEST_VIEWER_EMAIL && process.env.RADAR_TEST_VIEWER_PASSWORD) {
    const viewer = await browser.newPage();
    try {
      await viewer.goto(base + '/studio');
      await viewer.locator('input[name=email]').fill(process.env.RADAR_TEST_VIEWER_EMAIL);
      await viewer.locator('input[name=password]').fill(process.env.RADAR_TEST_VIEWER_PASSWORD);
      await viewer.getByRole('button', { name:'Sign in' }).click();
      await viewer.waitForURL(/dataset=real/);
      await viewer.goto(base + '/roles?dataset=real');
      await viewer.getByRole('link', { name:'Corrected Browser Posting' }).waitFor();
      assert.equal((await viewer.request.get(base + '/studio/asset?id=unknown')).status(),403);
      await viewer.goto(base + '/studio');
      await viewer.getByRole('heading', { name:'Viewer access' }).waitFor();
      await viewer.goto(base + '/digests');
      await viewer.getByRole('heading', { name:'Digest settings' }).waitFor();
      await viewer.locator('input[name=label]').fill('Weekly fixture');
      await viewer.getByRole('button', { name:'Save digest settings' }).click();
      await viewer.getByRole('heading', { name:'Weekly fixture' }).waitFor();
    } finally { await viewer.close(); }
  }
  await page.goto(base);
  assert.match(await page.locator('.metric').first().innerText(), /1.000/);

  await page.goto(base + '/digests');
  await page.getByText('Monthly market summary').waitFor();
  await page.goto(base + '/employers');
  await page.getByRole('heading', { name: 'Employers', exact: false }).first().waitFor();
  await page.goto(base + '/policy');
  await page.getByText('No verified regulatory updates').waitFor();
  await page.getByRole('button', { name: 'Add SEM reference drafts' }).click();
  await page.getByText('People with protection status S · review', { exact: true }).click();
  await page.getByRole('button', { name: 'Publish reviewed record' }).first().click();
  await page.getByRole('heading', { name: 'People with protection status S' }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  console.log('Chrome verified discovery, filters, editor review and publication, batch preview, dataset isolation, policy review, official logo and mobile layout.');
} finally {
  await browser.close();
}
