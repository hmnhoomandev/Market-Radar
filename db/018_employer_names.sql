-- How employers and skills are written on the pages. Stored names stay as the sources sent them, so a reload changes
-- nothing; these functions and the view only tidy them and count two spellings of one employer together.

-- Without a leading cost-centre code ("CH10 - ", "12391 "); a "name" of digits and signs only is no name.
CREATE OR REPLACE FUNCTION radar_employer_name(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN name ~ '^[0-9[:space:]%./-]+$' THEN 'Unnamed employer'
    ELSE btrim(regexp_replace(name, '^([A-Z]{2}[0-9]{2}[[:space:]]*-[[:space:]]*|([0-9]{4,5}|[0-9]{3}[a-z])[[:space:]]+)', '')) END
$$;

-- "0NLU" and "0NLU AG" are one employer: case, signs and legal forms do not count.
CREATE OR REPLACE FUNCTION radar_employer_key(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(nullif(btrim(regexp_replace(
    ' ' || regexp_replace(lower(radar_employer_name(name)), '[^[:alnum:]]+', '  ', 'g') || ' ',
    '( (ag|gmbh|sa|sarl|sàrl|sagl|ltd|inc|llc) |[[:space:]])+', ' ', 'g')), ''), lower(name))
$$;

-- ESCO names skills as activities ("provide ICT support"); the pages name the thing.
CREATE OR REPLACE FUNCTION radar_label(label text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN label LIKE 'provide %' THEN upper(substr(label, 9, 1)) || substr(label, 10) ELSE label END
$$;

-- Every company with the employer it stands for.
CREATE OR REPLACE VIEW radar_employers AS
  SELECT c.id AS company_id, min(c.id) OVER same AS id, min(radar_employer_name(c.name)) OVER same AS name, c.is_agency
  FROM radar_companies c WINDOW same AS (PARTITION BY radar_employer_key(c.name));
