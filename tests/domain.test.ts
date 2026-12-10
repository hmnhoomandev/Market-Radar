import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyId, escoId, iscoCode, jobId } from '../lib/domain/ids';

test('ESCO URIs become short, stable ids', () => {
  assert.equal(escoId('http://data.europa.eu/esco/occupation/258e46f9-0075-4a2e-adae-1ff0477e0f30'), 'esco:258e46f9-0075-4a2e-adae-1ff0477e0f30');
  assert.equal(escoId('http://data.europa.eu/esco/skill/ccd0a1d9-afda-43d9-b901-96344886e14d'), 'esco:ccd0a1d9-afda-43d9-b901-96344886e14d');
  assert.equal(iscoCode('http://data.europa.eu/esco/isco/C2511'), '2511');
  assert.equal(iscoCode('http://data.europa.eu/esco/isco/C25'), '25');
  assert.throws(() => escoId('https://example.org/occupation/1'), /Not an ESCO/);
  assert.throws(() => escoId('http://data.europa.eu/esco/isco/C2511'), /Not an ESCO/);
  assert.throws(() => iscoCode('http://data.europa.eu/esco/isco/2511'), /Not an ESCO ISCO/);
});

test('source records get prefixed ids', () => {
  assert.equal(jobId('x28', 20964894), 'x28:20964894');
  assert.equal(jobId('x28', ' 42 '), 'x28:42');
  assert.equal(companyId('x28', '4711'), 'x28:4711');
  assert.throws(() => jobId('x28', '  '), /Invalid source id/);
});
