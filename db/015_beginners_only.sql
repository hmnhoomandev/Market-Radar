-- A download that asks for beginners only is not a picture of the market (docs/guided-data-plan.md §9): jobs that only
-- such downloads have sent are marked, and left out of the beginner share and of comparisons between periods. The jobs
-- stored before the mark existed are marked once, from the file name of the loads that brought them.
-- Every statement is idempotent.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema() AND table_name = 'radar_jobs' AND column_name = 'beginners_only') THEN
    ALTER TABLE radar_jobs ADD COLUMN beginners_only boolean NOT NULL DEFAULT false;
    UPDATE radar_jobs j SET beginners_only = true
    WHERE j.source = 'techmap'
      AND EXISTS (SELECT 1 FROM radar_raw_records r JOIN radar_pipeline_runs p ON p.id = r.run_id
                  WHERE r.source = j.source AND r.external_id = j.external_id AND p.input LIKE '%-beginner-since-%')
      AND NOT EXISTS (SELECT 1 FROM radar_raw_records r JOIN radar_pipeline_runs p ON p.id = r.run_id
                      WHERE r.source = j.source AND r.external_id = j.external_id AND coalesce(p.input, '') NOT LIKE '%-beginner-since-%');
  END IF;
END $$;
