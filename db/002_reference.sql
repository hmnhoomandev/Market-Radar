-- Reference data for the MVP skeleton: ESCO, our own catalogues, mapping and code lists.
-- See docs/data-model.md §2. Every statement is idempotent; lib/db.ts applies this file on each start.
-- The value lists in CHECK constraints mirror lib/domain/vocabulary.ts (tests/schema.test.ts compares them).

-- Taxonomy -------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS radar_taxonomy_versions (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('esco','radar')),
  version text NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  stats jsonb NOT NULL DEFAULT '{}',
  failures jsonb NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS radar_isco_groups (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{1,4}$'),
  level smallint NOT NULL,
  parent_code text REFERENCES radar_isco_groups(code) DEFERRABLE INITIALLY DEFERRED,
  label_en text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}',
  CHECK (level = length(code))
);

CREATE TABLE IF NOT EXISTS radar_occupations (
  id text PRIMARY KEY CHECK (id LIKE 'esco:%'),
  uri text NOT NULL UNIQUE,
  esco_code text,
  isco_code text REFERENCES radar_isco_groups(code),
  label_en text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}',
  alt_labels jsonb NOT NULL DEFAULT '{}',
  description_en text,
  status text,
  taxonomy_version_id integer REFERENCES radar_taxonomy_versions(id)
);
CREATE INDEX IF NOT EXISTS radar_occupations_isco ON radar_occupations(isco_code);

-- skill_type and reuse_level come from the ESCO API unchanged, so they carry no CHECK: an unexpected
-- value must not abort a sync. The sync report lists unexpected values instead.
CREATE TABLE IF NOT EXISTS radar_skills (
  id text PRIMARY KEY CHECK (id ~ '^(esco|tech|soft):.+'),
  uri text UNIQUE,
  origin text NOT NULL CHECK (origin IN ('esco','radar')),
  label_en text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}',
  alt_labels jsonb NOT NULL DEFAULT '{}',
  skill_type text,
  reuse_level text,
  kind text NOT NULL CHECK (kind IN ('hard','soft','language','other')),
  level text CHECK (level IN ('category','skill','tool')),
  parent_id text REFERENCES radar_skills(id) DEFERRABLE INITIALLY DEFERRED,
  canonical_id text REFERENCES radar_skills(id) DEFERRABLE INITIALLY DEFERRED,
  status text,
  taxonomy_version_id integer REFERENCES radar_taxonomy_versions(id),
  CHECK ((origin = 'esco') = (uri IS NOT NULL)),
  CHECK (level IS NULL OR kind = 'hard'),
  CHECK (parent_id IS NULL OR parent_id <> id),
  CHECK (canonical_id IS NULL OR canonical_id <> id)
);
CREATE INDEX IF NOT EXISTS radar_skills_parent ON radar_skills(parent_id);

CREATE TABLE IF NOT EXISTS radar_skill_implications (
  skill_id text NOT NULL REFERENCES radar_skills(id) ON DELETE CASCADE,
  implies_skill_id text NOT NULL REFERENCES radar_skills(id) ON DELETE CASCADE,
  PRIMARY KEY (skill_id, implies_skill_id),
  CHECK (skill_id <> implies_skill_id)
);

CREATE TABLE IF NOT EXISTS radar_occupation_skills (
  occupation_id text NOT NULL REFERENCES radar_occupations(id) ON DELETE CASCADE,
  skill_id text NOT NULL REFERENCES radar_skills(id) ON DELETE CASCADE,
  relation text NOT NULL CHECK (relation IN ('essential','optional')),
  PRIMARY KEY (occupation_id, skill_id)
);

-- Role families --------------------------------------------------------------------------------------
-- Separate from Human's radar_role_families (Data Studio's tracked-role toggles) until the merge.

CREATE TABLE IF NOT EXISTS radar_role_family_catalog (
  id text PRIMARY KEY CHECK (id LIKE 'rf:%'),
  label_en text NOT NULL,
  sort integer NOT NULL DEFAULT 0,
  is_it boolean NOT NULL DEFAULT true,
  catch_all boolean NOT NULL DEFAULT false,
  refines text[] NOT NULL DEFAULT '{}' -- families this one specialises: AI value wins as "refined", no conflict
);
-- Added after the first local databases were built.
ALTER TABLE radar_role_family_catalog ADD COLUMN IF NOT EXISTS refines text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS radar_role_family_members (
  family_id text NOT NULL REFERENCES radar_role_family_catalog(id) ON DELETE CASCADE,
  occupation_id text REFERENCES radar_occupations(id),
  isco_code text REFERENCES radar_isco_groups(code),
  CHECK ((occupation_id IS NULL) <> (isco_code IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS radar_role_family_members_occupation
  ON radar_role_family_members(occupation_id) WHERE occupation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS radar_role_family_members_isco
  ON radar_role_family_members(isco_code) WHERE isco_code IS NOT NULL;

-- The family of every occupation: its own member row first, then the longest ISCO prefix that is a member,
-- otherwise rf:non-it. `via` names the rule that applied.
CREATE OR REPLACE VIEW radar_occupation_families AS
SELECT o.id AS occupation_id,
       coalesce(direct.family_id, prefix.family_id, 'rf:non-it') AS family_id,
       CASE WHEN direct.family_id IS NOT NULL THEN 'occupation'
            WHEN prefix.family_id IS NOT NULL THEN 'isco:' || prefix.isco_code
            ELSE 'default' END AS via
FROM radar_occupations o
LEFT JOIN radar_role_family_members direct ON direct.occupation_id = o.id
LEFT JOIN LATERAL (
  SELECT m.family_id, m.isco_code FROM radar_role_family_members m
  WHERE m.isco_code IS NOT NULL AND o.isco_code LIKE m.isco_code || '%'
  ORDER BY length(m.isco_code) DESC
  LIMIT 1
) prefix ON true;

-- Mapping --------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS radar_aliases (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  concept_type text NOT NULL CHECK (concept_type IN ('occupation','skill','language','education','industry')),
  concept_id text NOT NULL,
  alias text NOT NULL,
  alias_norm text NOT NULL,
  lang text,
  origin text NOT NULL CHECK (origin IN ('esco','x28','radar','ai')),
  reviewed boolean NOT NULL DEFAULT false,
  UNIQUE (concept_type, alias_norm, concept_id)
);

CREATE TABLE IF NOT EXISTS radar_source_tag_map (
  source text NOT NULL,
  tag_type text NOT NULL,
  tag_id text NOT NULL,
  tag_label text NOT NULL,
  concept_type text NOT NULL CHECK (concept_type IN ('occupation','skill','language','education','industry')),
  concept_id text,
  method text NOT NULL CHECK (method IN ('exact','alias','ai','manual')),
  confidence real NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  reviewed boolean NOT NULL DEFAULT false,
  taxonomy_version_id integer REFERENCES radar_taxonomy_versions(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, tag_type, tag_id)
);

CREATE TABLE IF NOT EXISTS radar_unknown_terms (
  concept_type text NOT NULL CHECK (concept_type IN ('occupation','skill','language','education','industry')),
  term_norm text NOT NULL,
  term text NOT NULL,
  count integer NOT NULL DEFAULT 1 CHECK (count > 0),
  first_seen timestamptz NOT NULL DEFAULT now(),
  suggested_concept_id text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','mapped','ignored')),
  PRIMARY KEY (concept_type, term_norm)
);

-- Code lists -----------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS radar_languages (
  code text PRIMARY KEY CHECK (code ~ '^[a-z]{2}$'),
  label_en text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS radar_cefr_levels (
  code text PRIMARY KEY CHECK (code IN ('A1','A2','B1','B2','C1','C2')),
  rank smallint NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS radar_education_levels (
  id text PRIMARY KEY,
  label_en text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}',
  isced text,
  rank smallint NOT NULL UNIQUE,
  bucket text NOT NULL CHECK (bucket IN ('none','vocational','tertiary'))
);

CREATE TABLE IF NOT EXISTS radar_regions (
  code text PRIMARY KEY,
  label text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS radar_cantons (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  bfs_number smallint UNIQUE,
  label text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}',
  region_code text REFERENCES radar_regions(code),
  country text NOT NULL CHECK (country IN ('CH','LI'))
);

CREATE TABLE IF NOT EXISTS radar_industries (
  code text PRIMARY KEY CHECK (code ~ '^[A-U]$'),
  label_en text NOT NULL,
  labels jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS radar_agencies (
  id text PRIMARY KEY,
  name text NOT NULL,
  name_norm text NOT NULL UNIQUE,
  uid text
);

CREATE TABLE IF NOT EXISTS radar_agency_phrases (
  phrase_norm text PRIMARY KEY,
  phrase text NOT NULL,
  lang text
);
