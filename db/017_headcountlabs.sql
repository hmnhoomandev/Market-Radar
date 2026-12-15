-- Headcount Labs and marks on employers (docs/headcountlabs-plan.md §3). Every statement is idempotent; lib/data/db.ts
-- applies this file on each start.
--   radar_source_inbox    every posting an API source has sent, whole, one row per posting; a portion of it is loaded
--   radar_source_sync     where the download of a source stands, and since when the next changes are asked for
--   radar_record_usage    records and requests used of a plan that counts them, by month and by day (UTC)
--   radar_employer_marks  employers left out of the statistics (never deleted), by their normalised name
--   radar_jobs.excluded_reason  why a job is left out; date_estimated: created_at is the day it was first seen

-- 🔒 payload holds the service's whole answer, with the posting text.
CREATE TABLE IF NOT EXISTS radar_source_inbox (
  source text NOT NULL CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  external_id text NOT NULL,
  payload jsonb NOT NULL,
  -- A hash of the fields the pipeline reads; null when the record cannot be used.
  job_hash text,
  -- The hash that was last loaded; null while the posting waits.
  loaded_hash text,
  company_name text,
  company_norm text,
  remote boolean NOT NULL DEFAULT false,
  countries smallint NOT NULL DEFAULT 0,
  open boolean NOT NULL DEFAULT true,
  source_updated_at timestamptz,
  first_fetched_at timestamptz NOT NULL DEFAULT now(),
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, external_id)
);

CREATE TABLE IF NOT EXISTS radar_source_sync (
  source text PRIMARY KEY CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  -- The download under way (group of title words, cursor); null when none is.
  state jsonb,
  -- The snapshot time of the last finished download.
  watermark timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS radar_record_usage (
  source text NOT NULL CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  period text NOT NULL CHECK (period ~ '^\d{4}-\d{2}(-\d{2})?$'),
  records integer NOT NULL DEFAULT 0 CHECK (records >= 0),
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  PRIMARY KEY (source, period)
);

CREATE TABLE IF NOT EXISTS radar_employer_marks (
  name_norm text PRIMARY KEY,
  name text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('reseller','suspicious','placeholder','other')),
  -- Turned off instead of deleted, so that the first list in vendor-data/ does not turn it on again.
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE radar_jobs ADD COLUMN IF NOT EXISTS excluded_reason text
  CHECK (excluded_reason IN ('reseller','suspicious','placeholder','other'));
ALTER TABLE radar_jobs ADD COLUMN IF NOT EXISTS date_estimated boolean NOT NULL DEFAULT false;

-- The same columns as in 006_levels.sql (which recreates the view without the last condition on each start); only the
-- condition is added.
CREATE OR REPLACE VIEW radar_universe AS
SELECT id, source, external_id, url, title, sample, created_at, updated_at, first_seen, last_seen,
       company_id, occupation_id, role_family_id, is_entry_level, posting_language,
       workload_min, workload_max, remote, experience_min_years, education_level_id,
       via_agency, agency_reason, quality_flags, seniority, seniority_group, closed_at
FROM radar_jobs
WHERE NOT deleted AND duplicate_of IS NULL AND is_it AND excluded_reason IS NULL;
