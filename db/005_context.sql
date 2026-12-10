-- People & policy (docs/insights-plan.md I11, step B3): official population statistics and rule changes, each with
-- an official Swiss federal reference. It follows Human's editorial model on main (radar_policy): an editor saves a
-- draft, which waits for review, and publishing copies the checked draft to the version staff see. Only the real
-- database is used (staff only); the demo database gets the empty table as well, because every migration runs on
-- both. Idempotent: lib/data/db.ts applies this file on each start.
CREATE TABLE IF NOT EXISTS radar_context (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 80),
  category text NOT NULL CHECK (category IN ('statistic','regulation')),
  -- The record being edited and the record staff see: title, geography, period, reference, explanation, and for
  -- a statistic its population, unit and value (lib/context.ts checks them).
  draft jsonb NOT NULL,
  published jsonb,
  -- review: a draft waits for an editor's check (a published version, if any, stays visible meanwhile).
  status text NOT NULL CHECK (status IN ('review','published','archived')),
  -- The staff id, or 'local' for the local editor; staff accounts are never deleted, only disabled.
  author_id text NOT NULL,
  reviewer_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CHECK ((status = 'published' AND published IS NOT NULL) OR (status = 'archived' AND published IS NULL) OR status = 'review')
);
CREATE INDEX IF NOT EXISTS radar_context_updated ON radar_context(updated_at DESC);
