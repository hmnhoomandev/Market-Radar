-- Staff accounts for sign-in (lib/staff.ts). Every statement is idempotent; lib/db.ts applies this file on each
-- start. The other tables of Human's first version (sources, imports, postings, digests, policy, clean runs)
-- are no longer created: their pages were replaced on feature/restructure (docs/restructure-plan.md R1).
CREATE TABLE IF NOT EXISTS radar_staff (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('viewer','editor')),
  secret text NOT NULL,
  generation integer NOT NULL DEFAULT 1,
  enabled boolean NOT NULL DEFAULT true,
  failures integer NOT NULL DEFAULT 0,
  retry_after timestamptz
);
