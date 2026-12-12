-- How many requests an API source has used in a calendar month (UTC), so that a connector can stop before a paid
-- overage (docs/data-pipeline-plan.md §10). Every statement is idempotent.
--   source    the source of radar_source_profiles (TechMap: 'techmap')
--   month     'YYYY-MM'
--   requests  requests sent, counted before they are sent, so a failed request counts too

CREATE TABLE IF NOT EXISTS radar_api_usage (
  source text NOT NULL CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  month text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, month)
);
