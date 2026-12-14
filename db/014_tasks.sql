-- Long work of the data page that runs after the click has been answered (docs/guided-data-plan.md §6): a TechMap
-- download, a load into the job tables, an AI reading. The page asks for this row while the work goes on. At most one
-- running task of a kind, so a second click cannot start it twice. Every statement is idempotent.
--   done, total       units of work (requests, texts); total is null when it is not known in advance
--   expected_seconds  from earlier tasks of the kind, for the time left
--   href, retry       where to go when it has finished, and where to try again when it has not

CREATE TABLE IF NOT EXISTS radar_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('fetch', 'load', 'ai')),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed')),
  done integer NOT NULL DEFAULT 0,
  total integer,
  expected_seconds real NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  href text,
  retry text NOT NULL,
  error text
);

CREATE UNIQUE INDEX IF NOT EXISTS radar_tasks_one_running ON radar_tasks(kind) WHERE status = 'running';
