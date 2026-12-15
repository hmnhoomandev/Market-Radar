// The figures of the Quality tab (docs/quality-page-plan.md): stored → used with its reasons, age by month, completeness
// and the lists behind "Needs your attention". Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { ingestJobs } from '../lib/pipeline/load-generic';
import { aiState, refusal } from '../lib/pipeline/ai-run';
import { attentionList, qualitySummary } from '../lib/pipeline/quality';
import { startRun } from '../lib/pipeline/runs';
import { placeLookup } from '../lib/sources/csv/adapter';
import { adaptTechmap } from '../lib/sources/techmap/adapter';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

const lookup = placeLookup([{ code: 'ZH', labels: ['Zürich'] }], []);
const words = (seed: string) => Array.from({ length: 60 }, (_, index) => `${seed}${index}`).join(' ');
const posting = (n: number, extra: Record<string, unknown> = {}) => ({
  identifier: `q${n}`, url: `https://q.example.test/jobs/${n}`, title: `Software Developer ${n}`, description: words(`q${n}x`),
  datePosted: '2026-03-10', hiringOrganization: { name: `Firma ${n} AG` }, jobLocation: { address: { addressRegion: 'Zürich' } }, ...extra,
});

test('stored, used and why not; months of the current year; what needs a look', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-quality-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  await loadCatalogues(db, await readCatalogues());

  const empty = await qualitySummary(db);
  assert.deepEqual([empty.stored, empty.used, empty.completeness, empty.attention.total], [0, 0, null, 0]);

  const records = [
    posting(1, { workHours: '80-100%', careerLevel: 'Junior' }),
    posting(2, { datePosted: '2026-11-02' }),
    posting(3, { datePosted: '2025-05-01', jobLocation: undefined }),
    posting(4), posting(5), posting(6),
  ];
  await ingestJobs(db, 'techmap', adaptTechmap(records, { source: 'techmap', lookup }), { input: 'q.json', asOf: '2026-12-01' });
  await db.query("UPDATE radar_jobs SET is_it = false WHERE external_id = 'q4'");
  await db.query("UPDATE radar_jobs SET duplicate_of = 'techmap:q1' WHERE external_id = 'q5'");
  // q6 is removed at the source and also not IT: it counts once, as removed.
  await db.query("UPDATE radar_jobs SET deleted = true, is_it = false WHERE external_id = 'q6'");
  await db.query("DELETE FROM radar_issues");
  await db.query(`INSERT INTO radar_issues(job_id, kind, field, detail) VALUES
    ('techmap:q1', 'consistency', 'entry_level', '{"experience_min_years": 3}'),
    ('techmap:q2', 'invalid_ai', NULL, '{"errors": ["seniority: quote not found", "tool: quote not found"]}'),
    ('techmap:q1', 'conflict', 'role_family', '{}'),
    (NULL, 'unmapped_tag', 'x28:SKILL:1', '{"label": "Fiktivtool", "jobs": 4}')`);
  // The AI has answered for q1 and q2 (with a dropped value); q3, q4 and q5 are still unread.
  await db.query(`INSERT INTO radar_enrichments(job_id, model, prompt_version, text_hash, valid)
    SELECT id, 'fake', 'enrich-2', text_hash, true FROM radar_jobs WHERE external_id IN ('q1', 'q2')`);

  const summary = await qualitySummary(db);
  assert.deepEqual([summary.stored, summary.used], [6, 3]);
  assert.deepEqual(summary.left_out, { removed: 1, repeated: 1, not_it: 1, marked: 0 });
  assert.equal(summary.as_of, '2026-12-01');
  assert.equal(summary.year, 2026);
  assert.equal(summary.posted_in_year, 2);
  assert.deepEqual(summary.months.map(month => month.jobs), [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
  assert.equal(summary.months[0].month, '2026-01');
  assert.deepEqual(summary.completeness, { place: 2 / 3, text: 1, workload: 1 / 3, level: 1 / 3 });
  // Unread texts: q3, q4, q5 (not q6, which is removed); with the dropped value of q2 that is four postings.
  assert.deepEqual(summary.attention, { contradictions: 1, tags: 1, ai: 4, unread: 3, matches: 0, total: 6 });

  // What a run would read, and how a running one is followed.
  const before = await aiState(db, 'fake');
  assert.deepEqual([before.estimate.to_read, before.running, before.failed], [3, null, null]);
  const run = await startRun(db, 'enrich', 'all', 'fake enrich-2');
  await db.query(`INSERT INTO radar_enrichments(job_id, run_id, model, prompt_version, text_hash, valid)
    SELECT id, $1, 'fake', 'enrich-2', text_hash, true FROM radar_jobs WHERE external_id = 'q3'`, [run]);
  const during = await aiState(db, 'fake');
  assert.deepEqual([during.estimate.to_read, during.running?.answered], [2, 1]);
  assert.equal(refusal({ to_read: 2, estimated_usd: 0.003 }, 2, 1), null);
  assert.match(refusal({ to_read: 3, estimated_usd: 0.004 }, 2, 1)!, /more than the 2/);
  assert.match(refusal({ to_read: 2, estimated_usd: 0.5 }, 2, 0.1)!, /USD 0.10 left/);
  assert.match(refusal({ to_read: 0, estimated_usd: 0 }, 2, null)!, /nothing left/);
  await db.query("DELETE FROM radar_enrichments WHERE run_id = $1", [run]);

  const contradictions = await attentionList(db, 'contradictions');
  assert.deepEqual(contradictions.map(row => [row.job_id, row.title, row.note]), [['techmap:q1', 'Software Developer 1', 'entry level, but asks for 3 years']]);
  assert.deepEqual((await attentionList(db, 'tags')).map(row => [row.job_id, row.title, row.note]), [[null, 'Fiktivtool', 'in 4 postings']]);
  const ai = await attentionList(db, 'ai');
  assert.equal(ai.length, 4);
  assert.deepEqual(ai.filter(row => row.job_id === 'techmap:q2').map(row => row.note), ['2 values dropped: seniority, tool']);
  assert.ok(ai.filter(row => row.note === 'not read by AI yet').length === 3);
});
