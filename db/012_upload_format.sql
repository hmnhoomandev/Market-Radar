-- How an uploaded file waits for the editor (lib/sources/file/read.ts): a table for the CSV connector, the postings of
-- an x28 export as JSON Lines, or postings fetched from TechMap (lib/pipeline/techmap-pull.ts). Every statement is idempotent.

ALTER TABLE radar_uploads ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'table' CHECK (format IN ('table', 'x28', 'techmap'));
