-- Saved reports (docs/insights-plan.md I10, step B1): a named Overview or Builder address, shared with the team.
-- Only the real database is used for them (staff only); the demo database gets the empty table as well, because
-- every migration runs on both. Idempotent: lib/data/db.ts applies this file on each start.
CREATE TABLE IF NOT EXISTS radar_reports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  page text NOT NULL CHECK (page IN ('overview','builder')),
  path text NOT NULL CHECK (path LIKE '/%' AND length(path) <= 2000),
  -- The staff id, or 'local' for the local editor; staff accounts are never deleted, only disabled.
  author_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_reports_updated ON radar_reports(updated_at DESC);
