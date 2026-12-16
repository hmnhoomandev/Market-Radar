-- A file an editor has sent from the sources page and has not confirmed yet (docs/data-pipeline-plan.md §10, step 8).
-- The file waits here while the editor checks the column matching and the preview; it is deleted after Load, after Cancel,
-- and by the next upload once it is a day old. Raw postings are kept in the raw layer only after the editor confirms.
-- Every statement is idempotent.

CREATE TABLE IF NOT EXISTS radar_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  name text NOT NULL,
  it_only boolean NOT NULL DEFAULT false,
  file_name text NOT NULL,
  content text NOT NULL,
  delimiter text,
  mapping jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
