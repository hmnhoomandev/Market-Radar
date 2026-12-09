CREATE TABLE IF NOT EXISTS radar_clean_runs (
  id text PRIMARY KEY,
  dataset text NOT NULL CHECK (dataset IN ('demo','real')),
  source_id text NOT NULL,
  row_count integer NOT NULL CHECK (row_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS radar_clean_candidates (
  run_id text NOT NULL REFERENCES radar_clean_runs(id) ON DELETE CASCADE,
  reference text NOT NULL,
  fingerprint text NOT NULL,
  title text NOT NULL,
  role text NOT NULL,
  employer text NOT NULL,
  posted_on date NOT NULL,
  candidate jsonb NOT NULL,
  PRIMARY KEY (run_id,reference)
);

ALTER TABLE radar_clean_candidates ADD COLUMN IF NOT EXISTS ordinal integer NOT NULL DEFAULT 0;
