CREATE TABLE IF NOT EXISTS radar_monitor_settings (
  key text PRIMARY KEY,
  settings jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS radar_pulse_receipts (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  minute_bucket bigint NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  transport text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued', 'accepted', 'failed')),
  provider_id text,
  UNIQUE (minute_bucket, recipient, subject)
);
