-- Short records of the intake gate (docs/data-pipeline-plan.md §3, §4 and §6). A record that is not stored as a job of its own
-- leaves one row here, so that the next load of its source recognises it, a source that keeps sending a job shows it is still
-- open, and the sources page can say how many records of a source we already had. Every statement is idempotent.
--   linked    the same job came from another source: job_id is the job we have
--   not_it    the title says it is not IT (config/it-titles.csv), reason names the term: never stored as a job
--   to_check  the record is stored as a job (job_id) but may be the same as twin_id: a person looks at it
-- resolution is what the person decided for a to_check row.

CREATE TABLE IF NOT EXISTS radar_job_links (
  source text NOT NULL,
  external_id text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('linked','not_it','to_check')),
  reason text NOT NULL,
  job_id text REFERENCES radar_jobs(id) ON DELETE SET NULL,
  twin_id text REFERENCES radar_jobs(id) ON DELETE SET NULL,
  url text,
  title text NOT NULL,
  company_name text,
  created_at timestamptz,
  first_seen date NOT NULL,
  last_seen date NOT NULL,
  run_id text REFERENCES radar_pipeline_runs(id),
  resolution text CHECK (resolution IN ('same','different')),
  PRIMARY KEY (source, external_id)
);
CREATE INDEX IF NOT EXISTS radar_job_links_job ON radar_job_links(job_id);
CREATE INDEX IF NOT EXISTS radar_job_links_outcome ON radar_job_links(outcome, source);
