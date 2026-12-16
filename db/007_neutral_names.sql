-- Neutral names (docs/data-pipeline-plan.md §7, step 4): nothing in the model says x28 any more, because jobs now come from
-- many sources. Every statement is idempotent; lib/data/db.ts applies this file on each start.
--   radar_job_fields.x28_value      -> source_value
--   origin 'x28'                    -> 'source'   (skills, languages, resolved_origin)
--   status 'x28_only'               -> 'source_only'
--   agency_reason 'x28_flag'        -> 'source_flag'
--   spot-check subject 'x28'        -> 'source'
-- radar_aliases.origin keeps 'x28': it says which catalogue an alias came from, not which source a job came from.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'radar_job_fields' AND column_name = 'x28_value') THEN
    ALTER TABLE radar_job_fields RENAME COLUMN x28_value TO source_value;
  END IF;
END $$;

-- Replace the CHECK constraints that still name x28 (found by what they say, so it works on any database state).
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conrelid::regclass::text AS tbl, conname FROM pg_constraint
    WHERE contype = 'c' AND pg_get_constraintdef(oid) LIKE '%x28%'
      AND conrelid::regclass::text IN ('radar_companies','radar_jobs','radar_job_skills','radar_job_languages','radar_job_fields','radar_spot_checks')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
  END LOOP;
END $$;

UPDATE radar_companies SET agency_reason = 'source_flag' WHERE agency_reason = 'x28_flag';
UPDATE radar_jobs SET agency_reason = 'source_flag' WHERE agency_reason = 'x28_flag';
UPDATE radar_job_skills SET origin = 'source' WHERE origin = 'x28';
UPDATE radar_job_languages SET origin = 'source' WHERE origin = 'x28';
UPDATE radar_job_fields SET resolved_origin = 'source' WHERE resolved_origin = 'x28';
UPDATE radar_job_fields SET status = 'source_only' WHERE status = 'x28_only';
UPDATE radar_spot_checks SET subject = 'source' WHERE subject = 'x28';

-- The same checks with the neutral values, added once.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('radar_companies', 'radar_companies_agency_reason_check', 'agency_reason IN (''source_flag'',''agency_list'')'),
    ('radar_jobs', 'radar_jobs_agency_reason_check', 'agency_reason IN (''source_flag'',''agency_list'',''phrase'')'),
    ('radar_job_skills', 'radar_job_skills_origin_check', 'origin IN (''source'',''ai'',''inferred'',''manual'')'),
    ('radar_job_languages', 'radar_job_languages_origin_check', 'origin IN (''source'',''ai'',''manual'')'),
    ('radar_job_fields', 'radar_job_fields_resolved_origin_check', 'resolved_origin IN (''source'',''ai'',''manual'',''rule'',''none'')'),
    ('radar_job_fields', 'radar_job_fields_status_check', 'status IN (''agree'',''refined'',''ai_only'',''source_only'',''conflict'',''none'')'),
    ('radar_spot_checks', 'radar_spot_checks_subject_check', 'subject IN (''ai'',''source'')')
  ) AS t(tbl, name, def)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = c.tbl::regclass AND conname = c.name) THEN
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (%s)', c.tbl, c.name, c.def);
    END IF;
  END LOOP;
END $$;

-- Issues keep the source's value under "source" in their details.
UPDATE radar_issues SET detail = (detail - 'x28') || jsonb_build_object('source', detail -> 'x28') WHERE detail ? 'x28';
