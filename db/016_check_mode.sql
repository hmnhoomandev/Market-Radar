-- How the postings of a check were chosen (docs/guided-data-plan.md §5). Only `random` checks make the accuracy score;
-- the first spot check was `stratified`; `doubtful` and `search` checks look for errors. Every statement is idempotent.

ALTER TABLE radar_spot_checks ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'stratified'
  CHECK (mode IN ('stratified', 'random', 'doubtful', 'search'));
