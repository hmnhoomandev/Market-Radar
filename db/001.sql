CREATE TABLE IF NOT EXISTS radar_sources (
  id text PRIMARY KEY,
  label text NOT NULL,
  dataset text NOT NULL CHECK (dataset IN ('demo','real')),
  rights text NOT NULL CHECK (rights IN ('private','approved')),
  mode text NOT NULL,
  cadence text NOT NULL,
  enabled boolean NOT NULL,
  url text,
  mapping jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS radar_imports (
  id text PRIMARY KEY,
  source_id text NOT NULL REFERENCES radar_sources(id),
  filename text NOT NULL,
  status text NOT NULL,
  input jsonb NOT NULL,
  mapping jsonb NOT NULL,
  asset_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE TABLE IF NOT EXISTS radar_postings (
  dataset text NOT NULL CHECK (dataset IN ('demo','real')),
  id text NOT NULL,
  fingerprint text NOT NULL,
  source_id text NOT NULL REFERENCES radar_sources(id),
  imported jsonb NOT NULL,
  correction jsonb NOT NULL DEFAULT '{}',
  published jsonb,
  status text NOT NULL DEFAULT 'review',
  PRIMARY KEY (dataset,id),
  UNIQUE (dataset,fingerprint)
);
CREATE TABLE IF NOT EXISTS radar_observations (
  run_id text NOT NULL REFERENCES radar_imports(id),
  dataset text NOT NULL,
  posting_id text NOT NULL,
  reference text NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL,
  PRIMARY KEY (run_id,reference),
  FOREIGN KEY (dataset,posting_id) REFERENCES radar_postings(dataset,id)
);
CREATE TABLE IF NOT EXISTS radar_revisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset text NOT NULL,
  posting_id text NOT NULL,
  action text NOT NULL,
  snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (dataset,posting_id) REFERENCES radar_postings(dataset,id)
);
CREATE TABLE IF NOT EXISTS radar_policy (
  id text PRIMARY KEY,
  category text NOT NULL CHECK (category IN ('statistic','regulation')),
  draft jsonb NOT NULL,
  published jsonb,
  status text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS radar_digests (
  id text PRIMARY KEY,
  label text NOT NULL,
  timezone text NOT NULL,
  frequency text NOT NULL,
  selection jsonb NOT NULL,
  paused boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS radar_deliveries (
  digest_id text NOT NULL REFERENCES radar_digests(id),
  period text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (digest_id,period)
);
ALTER TABLE radar_imports ADD COLUMN IF NOT EXISTS extracted_text text;
ALTER TABLE radar_deliveries ADD COLUMN IF NOT EXISTS payload jsonb;
ALTER TABLE radar_deliveries ADD COLUMN IF NOT EXISTS provider_id text;
