-- What an API says is left of its quota, from the headers of its answers (lib/sources/techmap/client.ts). The provider's
-- cycle starts on the day of the subscription, not on the first of a month, so this comes before the monthly counter of
-- radar_api_usage. Every statement is idempotent.
--   remaining  requests left in the running cycle
--   reset_at   when the cycle ends

CREATE TABLE IF NOT EXISTS radar_api_limits (
  source text PRIMARY KEY CHECK (source ~ '^[a-z][a-z0-9_-]{1,31}$'),
  remaining integer NOT NULL CHECK (remaining >= 0),
  reset_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
