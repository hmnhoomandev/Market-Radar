-- What the pipeline knows about a source that is not x28 (docs/data-pipeline-plan.md §10). Every statement is idempotent.
--   name       how the source is shown (the sources page)
--   kind       file or api
--   it_only    true when the source holds IT postings only: a posting with no other signal counts as IT. Otherwise it counts
--              as not IT until the AI has read it
--   delimiter  of a CSV file, as it was found on the first load
--   mapping    the columns of a CSV file matched to our fields, saved on the first load so that the next file of the
--              same provider loads without questions: { "title": "Stellentitel", "company": "Firma", ... }

CREATE TABLE IF NOT EXISTS radar_source_profiles (
  source text PRIMARY KEY CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('file','api')),
  it_only boolean NOT NULL DEFAULT false,
  delimiter text,
  mapping jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
