-- Pipeline runs, raw layer, star schema, AI enrichment and review for the MVP skeleton.
-- See docs/data-model.md §3–4. Every statement is idempotent; lib/db.ts applies this file on each start.
-- 🔒 marks private columns: raw payloads and posting text, which can contain personal data.

-- Pipeline -------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS radar_pipeline_runs (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('ingest','map','enrich','resolve','sync','evaluate')),
  source text NOT NULL,
  input text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','failed')),
  as_of date,
  stats jsonb NOT NULL DEFAULT '{}',
  warnings jsonb NOT NULL DEFAULT '[]'
);

-- 🔒 The only place where the original posting text lives.
CREATE TABLE IF NOT EXISTS radar_raw_records (
  source text NOT NULL,
  external_id text NOT NULL,
  payload_hash text NOT NULL,
  run_id text NOT NULL REFERENCES radar_pipeline_runs(id),
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, external_id, payload_hash)
);

-- Star schema ----------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS radar_companies (
  id text PRIMARY KEY,
  source text NOT NULL,
  source_company_id text NOT NULL,
  uid text,
  name text NOT NULL,
  is_agency boolean NOT NULL DEFAULT false,
  agency_reason text CHECK (agency_reason IN ('x28_flag','agency_list')),
  size_class text CHECK (size_class IN ('micro','small','medium','large')),
  industry_code text REFERENCES radar_industries(code),
  industries text[] NOT NULL DEFAULT '{}',
  market text CHECK (market IN ('national','regional','international')),
  UNIQUE (source, source_company_id),
  CHECK (is_agency = (agency_reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS radar_companies_uid ON radar_companies(uid);

CREATE TABLE IF NOT EXISTS radar_jobs (
  id text PRIMARY KEY,
  source text NOT NULL,
  external_id text NOT NULL,
  url text,
  title text NOT NULL,
  sample text CHECK (sample IN ('junior','general','both')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz,
  first_seen date NOT NULL,
  last_seen date NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  company_id text NOT NULL REFERENCES radar_companies(id),
  occupation_id text REFERENCES radar_occupations(id),
  role_family_id text NOT NULL REFERENCES radar_role_family_catalog(id),
  is_it boolean NOT NULL,
  is_entry_level boolean,
  posting_language text REFERENCES radar_languages(code),
  workload_min smallint CHECK (workload_min BETWEEN 0 AND 100),
  workload_max smallint CHECK (workload_max BETWEEN 0 AND 100),
  remote text CHECK (remote IN ('onsite','hybrid','remote')),
  experience_min_years real CHECK (experience_min_years >= 0),
  education_level_id text REFERENCES radar_education_levels(id),
  via_agency boolean NOT NULL DEFAULT false,
  agency_reason text CHECK (agency_reason IN ('x28_flag','agency_list','phrase')),
  duplicate_of text REFERENCES radar_jobs(id) DEFERRABLE INITIALLY DEFERRED,
  quality_flags text[] NOT NULL DEFAULT '{}'
    CHECK (quality_flags <@ ARRAY['stale','multi_region','no_location','language_unknown']::text[]),
  text_clean text, -- 🔒
  text_hash text,
  run_id text REFERENCES radar_pipeline_runs(id),
  UNIQUE (source, external_id),
  CHECK (first_seen <= last_seen),
  CHECK (workload_min IS NULL OR workload_max IS NULL OR workload_min <= workload_max),
  CHECK (via_agency = (agency_reason IS NOT NULL)),
  CHECK (duplicate_of IS NULL OR duplicate_of <> id)
);
CREATE INDEX IF NOT EXISTS radar_jobs_company ON radar_jobs(company_id);
CREATE INDEX IF NOT EXISTS radar_jobs_role_family ON radar_jobs(role_family_id);
CREATE INDEX IF NOT EXISTS radar_jobs_occupation ON radar_jobs(occupation_id);
CREATE INDEX IF NOT EXISTS radar_jobs_created ON radar_jobs(created_at);
CREATE INDEX IF NOT EXISTS radar_jobs_text_hash ON radar_jobs(text_hash);

-- Every metric starts from this view. It leaves out the private text. Later migrations add columns to it, so this
-- file creates it only when it does not exist yet (CREATE OR REPLACE would refuse to drop those columns).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_views WHERE schemaname = current_schema() AND viewname = 'radar_universe') THEN
    CREATE VIEW radar_universe AS
SELECT id, source, external_id, url, title, sample, created_at, updated_at, first_seen, last_seen,
       company_id, occupation_id, role_family_id, is_entry_level, posting_language,
       workload_min, workload_max, remote, experience_min_years, education_level_id,
       via_agency, agency_reason, quality_flags
FROM radar_jobs
WHERE NOT deleted AND duplicate_of IS NULL AND is_it;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS radar_job_locations (
  job_id text NOT NULL REFERENCES radar_jobs(id) ON DELETE CASCADE,
  canton text NOT NULL REFERENCES radar_cantons(code),
  n_locations smallint NOT NULL DEFAULT 1 CHECK (n_locations > 0),
  is_primary boolean NOT NULL DEFAULT false,
  PRIMARY KEY (job_id, canton)
);
CREATE UNIQUE INDEX IF NOT EXISTS radar_job_locations_primary ON radar_job_locations(job_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS radar_job_locations_canton ON radar_job_locations(canton);

-- The source tags of each job as received, in source order (docs/data-model.md §5). The tag map
-- (radar_source_tag_map) turns them into occupations and skills, so a new mapping needs no new ingest.
CREATE TABLE IF NOT EXISTS radar_job_tags (
  job_id text NOT NULL REFERENCES radar_jobs(id) ON DELETE CASCADE,
  tag_type text NOT NULL CHECK (tag_type IN ('JOB','JOB_CLUSTER','SKILL','JOB_EXPERIENCE','LANGUAGE_SKILL')),
  tag_id text NOT NULL,
  label text NOT NULL,
  phrase text,
  level text,
  position smallint NOT NULL CHECK (position >= 0),
  PRIMARY KEY (job_id, tag_type, tag_id)
);
CREATE INDEX IF NOT EXISTS radar_job_tags_tag ON radar_job_tags(tag_type, tag_id);

CREATE TABLE IF NOT EXISTS radar_job_skills (
  job_id text NOT NULL REFERENCES radar_jobs(id) ON DELETE CASCADE,
  skill_id text NOT NULL REFERENCES radar_skills(id),
  origin text NOT NULL CHECK (origin IN ('x28','ai','inferred','manual')),
  requirement text NOT NULL DEFAULT 'unknown' CHECK (requirement IN ('required','preferred','unknown')),
  evidence text,
  source_tag text,
  inferred_from text[],
  PRIMARY KEY (job_id, skill_id, origin),
  CHECK ((origin = 'inferred') = (inferred_from IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS radar_job_skills_skill ON radar_job_skills(skill_id);

CREATE TABLE IF NOT EXISTS radar_job_languages (
  job_id text NOT NULL REFERENCES radar_jobs(id) ON DELETE CASCADE,
  language text NOT NULL REFERENCES radar_languages(code),
  origin text NOT NULL CHECK (origin IN ('x28','ai','manual')),
  min_level text REFERENCES radar_cefr_levels(code),
  requirement text NOT NULL DEFAULT 'unknown' CHECK (requirement IN ('required','preferred','unknown')),
  evidence text,
  PRIMARY KEY (job_id, language, origin)
);
CREATE INDEX IF NOT EXISTS radar_job_languages_language ON radar_job_languages(language);

-- One row per job and language. Each attribute takes the first value present in the order manual, AI,
-- x28 (docs/data-model.md §4); a language found by only one source is kept.
CREATE OR REPLACE VIEW radar_job_languages_resolved AS
SELECT job_id,
       language,
       (array_agg(min_level ORDER BY priority) FILTER (WHERE min_level IS NOT NULL))[1] AS min_level,
       coalesce((array_agg(requirement ORDER BY priority) FILTER (WHERE requirement <> 'unknown'))[1], 'unknown') AS requirement,
       (array_agg(evidence ORDER BY priority) FILTER (WHERE evidence IS NOT NULL))[1] AS evidence,
       (array_agg(origin ORDER BY priority))[1] AS resolved_origin,
       array_agg(origin ORDER BY priority) AS origins
FROM (
  SELECT *, CASE origin WHEN 'manual' THEN 0 WHEN 'ai' THEN 1 ELSE 2 END AS priority
  FROM radar_job_languages
) ranked
GROUP BY job_id, language;

-- AI, verification and review ------------------------------------------------------------------------

-- The three-value store for scalar fields. The resolve step copies resolved values into radar_jobs.
CREATE TABLE IF NOT EXISTS radar_job_fields (
  job_id text NOT NULL REFERENCES radar_jobs(id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('is_it','role_family','occupation','entry_level','experience_min_years','education_level','remote','posting_language')),
  x28_value jsonb,
  ai_value jsonb,
  ai_evidence text,
  ai_confidence real CHECK (ai_confidence BETWEEN 0 AND 1),
  manual_value jsonb,
  resolved_value jsonb,
  resolved_origin text NOT NULL DEFAULT 'none' CHECK (resolved_origin IN ('x28','ai','manual','rule','none')),
  status text NOT NULL DEFAULT 'none' CHECK (status IN ('agree','refined','ai_only','x28_only','conflict','none')),
  PRIMARY KEY (job_id, field)
);

-- Doubles as the AI cache, keyed by text rather than by job: duplicates with the same cleaned text share
-- one enrichment. job_id records the job that first asked for it.
CREATE TABLE IF NOT EXISTS radar_enrichments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id text REFERENCES radar_jobs(id) ON DELETE SET NULL,
  run_id text REFERENCES radar_pipeline_runs(id),
  model text NOT NULL,
  prompt_version text NOT NULL,
  text_hash text NOT NULL,
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  cost_usd numeric(10,6) CHECK (cost_usd >= 0),
  response jsonb,
  valid boolean NOT NULL,
  errors jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS radar_enrichments_cache
  ON radar_enrichments(text_hash, prompt_version, model) WHERE valid;

-- At most one open issue per job, kind and field, so that re-runs do not pile up issues.
-- For unmapped tags, job_id is null and field holds the tag reference.
CREATE TABLE IF NOT EXISTS radar_issues (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id text REFERENCES radar_jobs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('conflict','invalid_ai','consistency','unmapped_tag')),
  field text,
  detail jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','ignored')),
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK ((status = 'open') = (resolved_at IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS radar_issues_open
  ON radar_issues(coalesce(job_id, ''), kind, coalesce(field, '')) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS radar_spot_checks (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id text NOT NULL REFERENCES radar_jobs(id) ON DELETE CASCADE,
  field text NOT NULL,
  item text NOT NULL,
  subject text NOT NULL CHECK (subject IN ('ai','x28')),
  verdict text NOT NULL CHECK (verdict IN ('right','wrong','missed')),
  reviewer text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_id, field, item, subject, reviewer)
);
