-- Levels and lifecycle (docs/data-pipeline-plan.md §5 and §7). Every statement is idempotent; lib/data/db.ts applies this file on each start.
--   seniority        the finer label: intern, apprentice, trainee, assistant, junior, mid, senior, lead (null = not stated)
--   seniority_group  junior, middle or senior, from the label (null = not stated, shown as "unknown")
--   closed_at        when the source says the posting closed; a closed posting still counts for the period it was published in
-- is_entry_level stays the filter everything reads; it is true for the junior group.

ALTER TABLE radar_jobs ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE radar_jobs ADD COLUMN IF NOT EXISTS seniority text
  CHECK (seniority IN ('intern','apprentice','trainee','assistant','junior','mid','senior','lead'));
ALTER TABLE radar_jobs ADD COLUMN IF NOT EXISTS seniority_group text
  CHECK (seniority_group IN ('junior','middle','senior'));

-- The three-value store gets the seniority field.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = 'radar_job_fields'::regclass AND conname = 'radar_job_fields_field_check'
                   AND pg_get_constraintdef(oid) LIKE '%seniority%') THEN
    ALTER TABLE radar_job_fields DROP CONSTRAINT IF EXISTS radar_job_fields_field_check;
    ALTER TABLE radar_job_fields ADD CONSTRAINT radar_job_fields_field_check CHECK (field IN
      ('is_it','role_family','occupation','entry_level','seniority','experience_min_years','education_level','remote','posting_language'));
  END IF;
END $$;

-- The new columns come last, so that the view can be replaced.
CREATE OR REPLACE VIEW radar_universe AS
SELECT id, source, external_id, url, title, sample, created_at, updated_at, first_seen, last_seen,
       company_id, occupation_id, role_family_id, is_entry_level, posting_language,
       workload_min, workload_max, remote, experience_min_years, education_level_id,
       via_agency, agency_reason, quality_flags, seniority, seniority_group, closed_at
FROM radar_jobs
WHERE NOT deleted AND duplicate_of IS NULL AND is_it;
