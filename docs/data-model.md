# Market Radar MVP: data model

Status: agreed on 2026-12-09 (step 1 of [mvp-plan.md](mvp-plan.md)). Companion: [metrics.md](metrics.md).

This document fixes the tables, the fields, where each value comes from and which source wins when sources disagree. It refines plan §5–7; the changes are listed in §8. Sample figures come from the raw 357-posting x28 sample.

## 1. Principles

- **Next to Human's tables.** All new tables are prefixed `radar_` and sit next to Human's tables, which stay unchanged (D9).
- **Migrations.** `lib/data/db.ts` applies every `db/NNN.sql` or `db/NNN_name.sql` file in number order, on every start, and refuses two files with the same number. Each file is idempotent (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE VIEW`). Reference tables go into `002_reference.sql`; pipeline, star, AI and review tables go into `003_pipeline.sql`.
- **Column types that both drivers read the same way.** PGlite (local and tests) and `pg` (shared PostgreSQL) differ on some types, so new tables avoid them:
  - identity ids are `integer`, not `bigint`: `pg` returns `bigint` as text, PGlite as a number;
  - `experience_min_years` is `real`, not `numeric`, which both return as text;
  - `date` columns are read as `YYYY-MM-DD` text in both, through a parser set in `lib/data/db.ts`. By default `pg` shifts them to local midnight.
  - Money (`cost_usd`) stays `numeric` and arrives as text; sum it in SQL.
- **Value lists** in CHECK constraints are repeated in `lib/domain/vocabulary.ts`, and `tests/schema.test.ts` fails when the two differ.
- **Readable text ids.** The configuration files in Git refer to these ids, and the ids survive a database rebuild.

  | Concept | Id format | Example |
  |---|---|---|
  | Job | `x28:<x28 id>` | `x28:20964894` |
  | Company | `x28:<x28 company id>` | `x28:4711` |
  | ESCO occupation or skill | `esco:<uuid from the URI>` | `esco:258e46f9-…` |
  | Our technology catalogue | `tech:<slug>` | `tech:postgresql`, `tech:sql`, `tech:cat-databases` |
  | Our own soft skill | `soft:<slug>` | `soft:resilience` |
  | Role family | `rf:<slug>` | `rf:data-engineer`, `rf:other-it`, `rf:non-it` |
  | Code lists | natural codes | canton `ZH`, language `de`, CEFR `B2`, NOGA `J`, education `efz` |

- **Privacy classes.**
  - *Public:* reference data.
  - *Internal:* derived job data, used for aggregates.
  - *Private:* raw payloads and posting text, which can contain personal data. Private columns are marked 🔒 below. They never reach the dashboard; only signed-in staff see them, on `/review`.

## 2. Reference tables (`002_reference.sql`)

### Taxonomy

**`radar_taxonomy_versions`**: one row per sync.
- `id` integer identity PK;
- `source`: `esco` or `radar`;
- `version` text: the version the ESCO API reports, otherwise the sync date;
- `synced_at` timestamptz;
- `stats` jsonb: counts per concept type and language;
- `failures` jsonb: pages and records that were skipped, with the reason.

**`radar_isco_groups`**
- `code` text PK, 1 to 4 digits;
- `level` smallint, 1 to 4;
- `parent_code` text;
- `label_en` text;
- `labels` jsonb `{de, fr, it, en}`.

**`radar_occupations`**
- `id` text PK (`esco:…`) and `uri` text, unique;
- `esco_code` text (`2511.3`) and `isco_code` text → `radar_isco_groups`;
- `label_en` text, `labels` jsonb `{de, fr, it, en}` and `alt_labels` jsonb `{de: [...], …}`;
- `description_en` text;
- `status` text;
- `taxonomy_version_id` integer.

**`radar_skills`**
- `id` text PK (`esco:…`, `tech:…` or `soft:…`);
- `uri` text, unique, null for our own concepts;
- `origin`: `esco` or `radar`;
- `label_en`, `labels`, `alt_labels`: as for occupations;
- ESCO attributes, null for our own concepts:
  - `skill_type`: the last segment of the ESCO skill-type URI, `knowledge` or `skill` (ESCO's "skill/competence"); a record with both is stored as `knowledge+skill`;
  - `reuse_level`: `transversal`, `cross-sector`, `sector-specific` or `occupation-specific`;
- `kind`: `hard`, `soft`, `language` or `other`. ESCO skills in the `skill-language-groups` scheme are `language` (they are also marked transversal, so this is checked first); the remaining knowledge and skill/competence items are `hard`. Other transversal skills are `soft` only when our soft-skill catalogue covers them (`canonical_id` is a `soft:` id); the rest are mostly digital skills ("use databases", "computer programming") and are `hard`. The catalogue load sets this every time, so it follows the catalogue;
- `level`: `category`, `skill` or `tool`, for hard skills only;
- `parent_id` text → `radar_skills`: a tool's skill, or a skill's category. This tree drives the drill-down in M4. ESCO hard skills that the catalogue does not cover get level `skill` and parent `tech:cat-other-professional`;
- `canonical_id` text → `radar_skills`. It is set on an ESCO skill that a catalogue entry covers; for example, ESCO "PostgreSQL" points to `tech:postgresql`. Lookups follow it, so metrics only ever see the canonical id;
- our soft-skill catalogue (`config/soft-skills.csv`, 32 `soft:` entries with DE, FR, IT and EN labels) groups x28's 94 soft tags and ESCO's transversal skills under a few clear names for M5. Its aliases include x28's soft-tag names; 22 entries link to an ESCO transversal skill through `canonical_id`;
- `status` text and `taxonomy_version_id` integer.

**`radar_skill_implications`**
- `skill_id`, `implies_skill_id`: both → `radar_skills`; PK on the pair;
- These are extra inference edges beyond the tree, for example "Power BI ⇒ Data visualisation".
- **Inference** is the transitive closure over `parent_id` plus these edges, computed in code and stored as `inferred` rows (§3).

**`radar_occupation_skills`**
- `occupation_id`, `skill_id`;
- `relation`: `essential` or `optional`;
- It is filled by the ESCO sync. The MVP metrics do not use it; it helps the AI choose between mapping candidates.

### Role families

**`radar_role_family_catalog`**
- `id` text PK (`rf:…`);
- `label_en` text;
- `sort` int;
- `is_it` boolean: false only for `rf:non-it`;
- `catch_all` boolean: true for `rf:other-it` and `rf:non-it`;
- `refines` text[]: the families this one specialises. Full-Stack Developer refines Software Developer and Web/Frontend Developer; Mobile Developer refines Software Developer; Cloud/DevOps Engineer refines System & Network Engineer and Software Developer. Catch-all families neither refine nor are refined.
- This table is separate from Human's `radar_role_families`, which holds the tracked-role toggles of Data Studio (see §8).

**`radar_role_family_members`**
- `family_id`;
- `occupation_id` *or* `isco_code`, exactly one of the two;
- An occupation belongs to at most one family. The loader rejects the configuration otherwise.

**From an occupation to its family**, first match wins:
1. the occupation is listed as a member;
2. its ISCO code, or an ISCO prefix of it, is listed as a member; the longest listed prefix wins. The IT prefixes (`133`, `25`, `35`) are listed as members of `rf:other-it`, so a more specific code such as `2512` can still point to a named family;
3. otherwise → `rf:non-it`.

The view `radar_occupation_families` applies these rules to every ESCO occupation (`occupation_id`, `family_id`, `via`).

Full-Stack Developer and Cloud/DevOps Engineer have no ESCO occupation, so jobs reach them only through the AI. An x28 JOB tag such as "DevOps Engineer" maps to the nearest ESCO occupation, for example ICT system administrator, and so to System & Network Engineer. Without a rule, every such job would raise a conflict between the x28 family and the AI family. The `refines` list settles this: when the AI names a family that refines the x28 family, the AI value wins with status `refined` and no issue (§4). Two families that do not refine each other still raise a conflict.

Families live in `config/role-families.csv`, members in `config/role-family-members.csv` (columns `family`, `esco_uri`, `isco_code`, `label`, `note`; exactly one of `esco_uri` and `isco_code`).

### Mapping

**`radar_aliases`**
- `id` integer identity PK;
- `concept_type`: `occupation`, `skill`, `language`, `education` or `industry`;
- `concept_id`;
- `alias` and `alias_norm`, the alias after `normalize()`;
- `lang`;
- `origin`: `esco`, `x28`, `radar` or `ai`;
- `reviewed` boolean;
- unique on (`concept_type`, `alias_norm`, `concept_id`). Our own aliases (`radar`) take precedence: if one matches, only `radar` aliases count. ESCO alternative labels are noisy across languages (French "CMS" names surface-mount technology, German "SQL" names database management systems). When the remaining candidates point to several concepts, the term is ambiguous and goes to the candidate step.

**`radar_source_tag_map`**
- `source`, `tag_type`, `tag_id`: PK;
- `tag_label`;
- `concept_type`, `concept_id`; `concept_id` is null for a reviewed "no match";
- `method`: `exact`, `alias`, `ai` or `manual`;
- `confidence` real, 0 to 1;
- `reviewed` boolean;
- `taxonomy_version_id`, `updated_at`.
- It covers the x28 tag types `JOB`, `SKILL`, `JOB_EXPERIENCE` (numeric ids) and company `INDUSTRY`. INDUSTRY rows come from `config/x28-industries.csv`; LANGUAGE_SKILL ids are already ISO codes and need no row.

**Mapping x28 tags** (plan step 5, `lib/pipeline/mapping.ts`, `npm run pipeline -- map x28`). Every JOB, SKILL and numeric JOB_EXPERIENCE tag of the loaded jobs gets a row, in this order:
1. **Reviewed rows** from `config/x28-tag-map.csv` (columns `tag_type`, `tag_id`, `tag_label`, `concept_id`, `concept_label`, `method`, `note`). They win and are never overwritten; an empty `concept_id` is a reviewed "no concept fits". A row naming an unknown concept stops the run before anything changes. Removing a row hands the tag back to the automatic steps.
2. **Exact or alias match** of the label, also without parenthesised qualifiers and with spaces removed ("Software-Entwickler" = "Softwareentwickler"). Confidence: exact 1.0 for our catalogues and 0.95 for ESCO; alias 0.95 and 0.8; space-free 0.9 and 0.75. A match through our own aliases counts as reviewed.
3. **Candidates and the AI.** The candidate search is local (`lib/taxonomy/candidates.ts`) instead of ESCO's search API: it covers our catalogues too, and needs no calls. It scores character trigrams (German compounds), shared words after light stemming weighted by rarity ("solve problems" ~ "problem solving"; "engineer" counts little), and known names inside longer terms. The AI (`lib/ai/map-tags.ts`, OpenRouter) works in two passes: English search terms in ESCO style per tag ("ICT-Supporter" → "ICT help desk agent"), then a choice among at most 14 candidates, or none, with a confidence. Only tag labels and up to three short x28 example phrases are sent, never posting texts. Code rejects answers that name no offered candidate or answer a tag twice.
- Automatic rows are kept on later runs; `--refresh` maps them again. Tags without a row are always tried.
- A tag in 3 or more jobs that ends without a concept and without review opens an `unmapped_tag` issue; it closes once the tag is mapped or reviewed.
- After mapping, all x28 jobs are re-projected and resolved again (§7). The run report and `/quality` show the coverage: tags and occurrences mapped per tag type, by method and by confidence, and the most frequent unmapped and uncertain tags. `npm run pipeline -- review x28 <file>` writes the whole current map as a worksheet.

**`radar_unknown_terms`**
- `concept_type`, `term_norm`: PK;
- `term`, `count`, `first_seen`;
- `suggested_concept_id`;
- `status`: `open`, `mapped` or `ignored`.
- It collects terms that the AI returns and the catalogue lacks.

### Code lists

| Table | Columns | Content |
|---|---|---|
| `radar_languages` | `code` PK, `label_en`, `labels` | ISO 639-1 |
| `radar_cefr_levels` | `code` PK, `rank` | A1–C2 |
| `radar_education_levels` | `id` PK, `label_en`, `labels`, `isced`, `rank`, `bucket` | `none` (rank 0, bucket `none`), `eba`, `efz` (bucket `vocational`), `hf`, `bachelor`, `master` (bucket `tertiary`) |
| `radar_regions` | `code` PK, `label` | the 7 BFS large regions, CH01–CH07 |
| `radar_cantons` | `code` PK, `bfs_number`, `label`, `labels`, `region_code`, `country` | the 26 cantons plus `LI` (no BFS number, no region) |
| `radar_industries` | `code` PK, `label_en`, `labels` | NOGA 2008 sections A–U; the 32 x28 industries map to them through `radar_source_tag_map` |
| `radar_agencies` | `id` PK, `name`, `name_norm`, `uid` | known agencies, by name |
| `radar_agency_phrases` | `phrase`, `phrase_norm`, `lang` | for example "im Auftrag unseres Kunden" |

## 3. Pipeline, star and AI tables (`003_pipeline.sql`)

### Pipeline

**`radar_pipeline_runs`**
- `id` text PK (UUID);
- `kind`: `ingest`, `map`, `enrich`, `resolve`, `sync` or `evaluate`;
- `source`;
- `input`: the file name, without its path;
- `started_at`, `finished_at`;
- `status`: `running`, `ok` or `failed`;
- `as_of` date;
- `stats` jsonb, `warnings` jsonb.

**`radar_raw_records`** 🔒
- `source`, `external_id`, `payload_hash` (SHA-256 of the canonical JSON): PK;
- `run_id`, `payload` jsonb, `fetched_at`.
- This is the only place the original text lives.
- Every valid record is kept, also those the intake gate turns away, so that a rejection can be judged again.

**`radar_job_links`** (migration 008): the short records of the intake gate, for records that are not stored as a job of their own.
- `source`, `external_id`: PK;
- `outcome`: `linked` (the same job came from another source; `job_id` is the job we have), `not_it` (the title says it is not IT; `reason` names the term) or `to_check` (stored as the job `job_id` but possibly the same as `twin_id`);
- `reason`: the rule that decided (`url`, `title`, `text`, `title: <term>`, or the sentence for a `to_check` row);
- `url`, `title`, `company_name`, `created_at`, `first_seen`, `last_seen`, `run_id`;
- `resolution` (`same` or `different`): what a person decided for a `to_check` row.
- A record that is `seen` again moves `last_seen` only. The ladder and the title rules are in docs/data-pipeline-plan.md §4 and §6; `config/it-titles.csv` holds the title terms (kind `it` or `non_it`, match `word` or `stem`).

**`radar_source_profiles`** (migration 009): what the pipeline knows about a source that is not x28.
- `source`: PK, a short name (`^[a-z][a-z0-9_-]{1,31}# Market Radar MVP: data model

Status: agreed on 2026-12-09 (step 1 of [mvp-plan.md](mvp-plan.md)). Companion: [metrics.md](metrics.md).

This document fixes the tables, the fields, where each value comes from and which source wins when sources disagree. It refines plan §5–7; the changes are listed in §8. Sample figures come from the raw 357-posting x28 sample.

## 1. Principles

- **Next to Human's tables.** All new tables are prefixed `radar_` and sit next to Human's tables, which stay unchanged (D9).
- **Migrations.** `lib/data/db.ts` applies every `db/NNN.sql` or `db/NNN_name.sql` file in number order, on every start, and refuses two files with the same number. Each file is idempotent (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE VIEW`). Reference tables go into `002_reference.sql`; pipeline, star, AI and review tables go into `003_pipeline.sql`.
- **Column types that both drivers read the same way.** PGlite (local and tests) and `pg` (shared PostgreSQL) differ on some types, so new tables avoid them:
  - identity ids are `integer`, not `bigint`: `pg` returns `bigint` as text, PGlite as a number;
  - `experience_min_years` is `real`, not `numeric`, which both return as text;
  - `date` columns are read as `YYYY-MM-DD` text in both, through a parser set in `lib/data/db.ts`. By default `pg` shifts them to local midnight.
  - Money (`cost_usd`) stays `numeric` and arrives as text; sum it in SQL.
- **Value lists** in CHECK constraints are repeated in `lib/domain/vocabulary.ts`, and `tests/schema.test.ts` fails when the two differ.
- **Readable text ids.** The configuration files in Git refer to these ids, and the ids survive a database rebuild.

  | Concept | Id format | Example |
  |---|---|---|
  | Job | `x28:<x28 id>` | `x28:20964894` |
  | Company | `x28:<x28 company id>` | `x28:4711` |
  | ESCO occupation or skill | `esco:<uuid from the URI>` | `esco:258e46f9-…` |
  | Our technology catalogue | `tech:<slug>` | `tech:postgresql`, `tech:sql`, `tech:cat-databases` |
  | Our own soft skill | `soft:<slug>` | `soft:resilience` |
  | Role family | `rf:<slug>` | `rf:data-engineer`, `rf:other-it`, `rf:non-it` |
  | Code lists | natural codes | canton `ZH`, language `de`, CEFR `B2`, NOGA `J`, education `efz` |

- **Privacy classes.**
  - *Public:* reference data.
  - *Internal:* derived job data, used for aggregates.
  - *Private:* raw payloads and posting text, which can contain personal data. Private columns are marked 🔒 below. They never reach the dashboard; only signed-in staff see them, on `/review`.

## 2. Reference tables (`002_reference.sql`)

### Taxonomy

**`radar_taxonomy_versions`**: one row per sync.
- `id` integer identity PK;
- `source`: `esco` or `radar`;
- `version` text: the version the ESCO API reports, otherwise the sync date;
- `synced_at` timestamptz;
- `stats` jsonb: counts per concept type and language;
- `failures` jsonb: pages and records that were skipped, with the reason.

**`radar_isco_groups`**
- `code` text PK, 1 to 4 digits;
- `level` smallint, 1 to 4;
- `parent_code` text;
- `label_en` text;
- `labels` jsonb `{de, fr, it, en}`.

**`radar_occupations`**
- `id` text PK (`esco:…`) and `uri` text, unique;
- `esco_code` text (`2511.3`) and `isco_code` text → `radar_isco_groups`;
- `label_en` text, `labels` jsonb `{de, fr, it, en}` and `alt_labels` jsonb `{de: [...], …}`;
- `description_en` text;
- `status` text;
- `taxonomy_version_id` integer.

**`radar_skills`**
- `id` text PK (`esco:…`, `tech:…` or `soft:…`);
- `uri` text, unique, null for our own concepts;
- `origin`: `esco` or `radar`;
- `label_en`, `labels`, `alt_labels`: as for occupations;
- ESCO attributes, null for our own concepts:
  - `skill_type`: the last segment of the ESCO skill-type URI, `knowledge` or `skill` (ESCO's "skill/competence"); a record with both is stored as `knowledge+skill`;
  - `reuse_level`: `transversal`, `cross-sector`, `sector-specific` or `occupation-specific`;
- `kind`: `hard`, `soft`, `language` or `other`. ESCO skills in the `skill-language-groups` scheme are `language` (they are also marked transversal, so this is checked first); the remaining knowledge and skill/competence items are `hard`. Other transversal skills are `soft` only when our soft-skill catalogue covers them (`canonical_id` is a `soft:` id); the rest are mostly digital skills ("use databases", "computer programming") and are `hard`. The catalogue load sets this every time, so it follows the catalogue;
- `level`: `category`, `skill` or `tool`, for hard skills only;
- `parent_id` text → `radar_skills`: a tool's skill, or a skill's category. This tree drives the drill-down in M4. ESCO hard skills that the catalogue does not cover get level `skill` and parent `tech:cat-other-professional`;
- `canonical_id` text → `radar_skills`. It is set on an ESCO skill that a catalogue entry covers; for example, ESCO "PostgreSQL" points to `tech:postgresql`. Lookups follow it, so metrics only ever see the canonical id;
- our soft-skill catalogue (`config/soft-skills.csv`, 32 `soft:` entries with DE, FR, IT and EN labels) groups x28's 94 soft tags and ESCO's transversal skills under a few clear names for M5. Its aliases include x28's soft-tag names; 22 entries link to an ESCO transversal skill through `canonical_id`;
- `status` text and `taxonomy_version_id` integer.

**`radar_skill_implications`**
- `skill_id`, `implies_skill_id`: both → `radar_skills`; PK on the pair;
- These are extra inference edges beyond the tree, for example "Power BI ⇒ Data visualisation".
- **Inference** is the transitive closure over `parent_id` plus these edges, computed in code and stored as `inferred` rows (§3).

**`radar_occupation_skills`**
- `occupation_id`, `skill_id`;
- `relation`: `essential` or `optional`;
- It is filled by the ESCO sync. The MVP metrics do not use it; it helps the AI choose between mapping candidates.

### Role families

**`radar_role_family_catalog`**
- `id` text PK (`rf:…`);
- `label_en` text;
- `sort` int;
- `is_it` boolean: false only for `rf:non-it`;
- `catch_all` boolean: true for `rf:other-it` and `rf:non-it`;
- `refines` text[]: the families this one specialises. Full-Stack Developer refines Software Developer and Web/Frontend Developer; Mobile Developer refines Software Developer; Cloud/DevOps Engineer refines System & Network Engineer and Software Developer. Catch-all families neither refine nor are refined.
- This table is separate from Human's `radar_role_families`, which holds the tracked-role toggles of Data Studio (see §8).

**`radar_role_family_members`**
- `family_id`;
- `occupation_id` *or* `isco_code`, exactly one of the two;
- An occupation belongs to at most one family. The loader rejects the configuration otherwise.

**From an occupation to its family**, first match wins:
1. the occupation is listed as a member;
2. its ISCO code, or an ISCO prefix of it, is listed as a member; the longest listed prefix wins. The IT prefixes (`133`, `25`, `35`) are listed as members of `rf:other-it`, so a more specific code such as `2512` can still point to a named family;
3. otherwise → `rf:non-it`.

The view `radar_occupation_families` applies these rules to every ESCO occupation (`occupation_id`, `family_id`, `via`).

Full-Stack Developer and Cloud/DevOps Engineer have no ESCO occupation, so jobs reach them only through the AI. An x28 JOB tag such as "DevOps Engineer" maps to the nearest ESCO occupation, for example ICT system administrator, and so to System & Network Engineer. Without a rule, every such job would raise a conflict between the x28 family and the AI family. The `refines` list settles this: when the AI names a family that refines the x28 family, the AI value wins with status `refined` and no issue (§4). Two families that do not refine each other still raise a conflict.

Families live in `config/role-families.csv`, members in `config/role-family-members.csv` (columns `family`, `esco_uri`, `isco_code`, `label`, `note`; exactly one of `esco_uri` and `isco_code`).

### Mapping

**`radar_aliases`**
- `id` integer identity PK;
- `concept_type`: `occupation`, `skill`, `language`, `education` or `industry`;
- `concept_id`;
- `alias` and `alias_norm`, the alias after `normalize()`;
- `lang`;
- `origin`: `esco`, `x28`, `radar` or `ai`;
- `reviewed` boolean;
- unique on (`concept_type`, `alias_norm`, `concept_id`). Our own aliases (`radar`) take precedence: if one matches, only `radar` aliases count. ESCO alternative labels are noisy across languages (French "CMS" names surface-mount technology, German "SQL" names database management systems). When the remaining candidates point to several concepts, the term is ambiguous and goes to the candidate step.

**`radar_source_tag_map`**
- `source`, `tag_type`, `tag_id`: PK;
- `tag_label`;
- `concept_type`, `concept_id`; `concept_id` is null for a reviewed "no match";
- `method`: `exact`, `alias`, `ai` or `manual`;
- `confidence` real, 0 to 1;
- `reviewed` boolean;
- `taxonomy_version_id`, `updated_at`.
- It covers the x28 tag types `JOB`, `SKILL`, `JOB_EXPERIENCE` (numeric ids) and company `INDUSTRY`. INDUSTRY rows come from `config/x28-industries.csv`; LANGUAGE_SKILL ids are already ISO codes and need no row.

**Mapping x28 tags** (plan step 5, `lib/pipeline/mapping.ts`, `npm run pipeline -- map x28`). Every JOB, SKILL and numeric JOB_EXPERIENCE tag of the loaded jobs gets a row, in this order:
1. **Reviewed rows** from `config/x28-tag-map.csv` (columns `tag_type`, `tag_id`, `tag_label`, `concept_id`, `concept_label`, `method`, `note`). They win and are never overwritten; an empty `concept_id` is a reviewed "no concept fits". A row naming an unknown concept stops the run before anything changes. Removing a row hands the tag back to the automatic steps.
2. **Exact or alias match** of the label, also without parenthesised qualifiers and with spaces removed ("Software-Entwickler" = "Softwareentwickler"). Confidence: exact 1.0 for our catalogues and 0.95 for ESCO; alias 0.95 and 0.8; space-free 0.9 and 0.75. A match through our own aliases counts as reviewed.
3. **Candidates and the AI.** The candidate search is local (`lib/taxonomy/candidates.ts`) instead of ESCO's search API: it covers our catalogues too, and needs no calls. It scores character trigrams (German compounds), shared words after light stemming weighted by rarity ("solve problems" ~ "problem solving"; "engineer" counts little), and known names inside longer terms. The AI (`lib/ai/map-tags.ts`, OpenRouter) works in two passes: English search terms in ESCO style per tag ("ICT-Supporter" → "ICT help desk agent"), then a choice among at most 14 candidates, or none, with a confidence. Only tag labels and up to three short x28 example phrases are sent, never posting texts. Code rejects answers that name no offered candidate or answer a tag twice.
- Automatic rows are kept on later runs; `--refresh` maps them again. Tags without a row are always tried.
- A tag in 3 or more jobs that ends without a concept and without review opens an `unmapped_tag` issue; it closes once the tag is mapped or reviewed.
- After mapping, all x28 jobs are re-projected and resolved again (§7). The run report and `/quality` show the coverage: tags and occurrences mapped per tag type, by method and by confidence, and the most frequent unmapped and uncertain tags. `npm run pipeline -- review x28 <file>` writes the whole current map as a worksheet.

**`radar_unknown_terms`**
- `concept_type`, `term_norm`: PK;
- `term`, `count`, `first_seen`;
- `suggested_concept_id`;
- `status`: `open`, `mapped` or `ignored`.
- It collects terms that the AI returns and the catalogue lacks.

### Code lists

| Table | Columns | Content |
|---|---|---|
| `radar_languages` | `code` PK, `label_en`, `labels` | ISO 639-1 |
| `radar_cefr_levels` | `code` PK, `rank` | A1–C2 |
| `radar_education_levels` | `id` PK, `label_en`, `labels`, `isced`, `rank`, `bucket` | `none` (rank 0, bucket `none`), `eba`, `efz` (bucket `vocational`), `hf`, `bachelor`, `master` (bucket `tertiary`) |
| `radar_regions` | `code` PK, `label` | the 7 BFS large regions, CH01–CH07 |
| `radar_cantons` | `code` PK, `bfs_number`, `label`, `labels`, `region_code`, `country` | the 26 cantons plus `LI` (no BFS number, no region) |
| `radar_industries` | `code` PK, `label_en`, `labels` | NOGA 2008 sections A–U; the 32 x28 industries map to them through `radar_source_tag_map` |
| `radar_agencies` | `id` PK, `name`, `name_norm`, `uid` | known agencies, by name |
| `radar_agency_phrases` | `phrase`, `phrase_norm`, `lang` | for example "im Auftrag unseres Kunden" |

## 3. Pipeline, star and AI tables (`003_pipeline.sql`)

### Pipeline

**`radar_pipeline_runs`**
- `id` text PK (UUID);
- `kind`: `ingest`, `map`, `enrich`, `resolve`, `sync` or `evaluate`;
- `source`;
- `input`: the file name, without its path;
- `started_at`, `finished_at`;
- `status`: `running`, `ok` or `failed`;
- `as_of` date;
- `stats` jsonb, `warnings` jsonb.

**`radar_raw_records`** 🔒
- `source`, `external_id`, `payload_hash` (SHA-256 of the canonical JSON): PK;
- `run_id`, `payload` jsonb, `fetched_at`.
- This is the only place the original text lives.
- Every valid record is kept, also those the intake gate turns away, so that a rejection can be judged again.

**`radar_job_links`** (migration 008): the short records of the intake gate, for records that are not stored as a job of their own.
- `source`, `external_id`: PK;
- `outcome`: `linked` (the same job came from another source; `job_id` is the job we have), `not_it` (the title says it is not IT; `reason` names the term) or `to_check` (stored as the job `job_id` but possibly the same as `twin_id`);
- `reason`: the rule that decided (`url`, `title`, `text`, `title: <term>`, or the sentence for a `to_check` row);
- `url`, `title`, `company_name`, `created_at`, `first_seen`, `last_seen`, `run_id`;
- `resolution` (`same` or `different`): what a person decided for a `to_check` row.
- A record that is `seen` again moves `last_seen` only. The ladder and the title rules are in docs/data-pipeline-plan.md §4 and §6; ); `name`: how it is shown; `kind`: `file` or `api`;
- `it_only`: true when the source holds IT postings only. A posting with no other signal then counts as IT by rule; in any other source it counts as not IT until the AI has read it (x28, the demo and tests have no profile and count as IT-only);
- `delimiter`, `mapping`: the CSV columns matched to our fields, saved with the first load so that the next file of the provider loads without questions. The canonical fields are `id, title, company, created, text, url, place, workload, level, language, closed, uid`; `title`, `company` and `created` are required.
- `config/places.csv` maps a place name to a canton (Zürich → ZH); a place that is in neither the cantons nor this file counts as "no location" and is listed in the load's notes.

**`radar_uploads`** (migration 010): a file sent from the sources page that waits for the editor's confirmation (`source`, `name`, `it_only`, `file_name`, `content`, `delimiter`, `mapping`). It is deleted after Load or Cancel, and by the next upload once it is a day old. Editors only.

**`radar_api_usage`** (migration 011): the requests an API source has used in a calendar month (UTC): `source`, `month` (`YYYY-MM`), `requests`. A connector counts a request before it sends it and stops when the month's quota is spent, so a failed request counts too and the count never falls behind what the provider bills. Today only TechMap uses it.

**Headcount Labs** (migration 017, docs/headcountlabs-plan.md): `radar_source_inbox` holds every downloaded posting whole, one row per source and posting id, until a portion is loaded; `radar_source_sync` holds where a download stands and since when to ask for changes; `radar_record_usage` counts records and requests per month and day. `radar_employer_marks` names employers left out (reseller, suspicious, not a real name, other); their jobs get `radar_jobs.excluded_reason`, which takes them out of `radar_universe`, and are never deleted. `radar_jobs.date_estimated` says that `created_at` is the first-seen date.

### Star schema

**`radar_companies`**
- `id` text PK (`x28:…`);
- `source`, `source_company_id`;
- `uid`: CHE number, for linking across sources;
- `name`;
- `is_agency` boolean and `agency_reason` (`source_flag` or `agency_list`);
- `size_class`: `micro`, `small`, `medium` or `large`, from x28 size 57000001–57000004;
- `industry_code`: the first mapped NOGA section; `industries` text[]: every mapped section;
- `market`: x28 MARKET, one of `national`, `regional` or `international`.

**`radar_jobs`**: the fact table.

| Group | Columns |
|---|---|
| Identity | `id` PK, `source`, `external_id`, `url`, `title`, `sample` (`junior`, `general` or `both`) |
| Dates | `created_at`, `updated_at`, `first_seen`, `last_seen` (as-of dates of runs), `closed_at` (the source's closing date; closed jobs stay in the history), `deleted` |
| Classification (resolved) | `company_id`, `occupation_id`, `role_family_id` (never null), `is_it`, `is_entry_level` (null = unknown), `seniority` (finer label: `intern`, `apprentice`, `trainee`, `assistant`, `junior`, `mid`, `senior`, `lead`; null = unknown), `seniority_group` (`junior`, `middle`, `senior`, derived from the label; null = unknown), `posting_language` |
| Conditions (resolved) | `workload_min`, `workload_max` (percent), `remote` (`onsite`, `hybrid`, `remote` or null), `experience_min_years` real, `education_level_id` |
| Agency | `via_agency`, `agency_reason` (`source_flag`, `agency_list` or `phrase`) |
| Housekeeping | `duplicate_of` → `radar_jobs`, `quality_flags` text[], `text_clean` 🔒, `text_hash`, `run_id` |

`quality_flags` can hold `stale`, `multi_region`, `no_location` and `language_unknown`.

**`radar_universe`** (view): `radar_jobs` where `NOT deleted AND duplicate_of IS NULL AND is_it`. Every metric starts from this view.

**`radar_job_locations`**
- `job_id`, `canton`: PK;
- `n_locations`: how many x28 geolocations fall in that canton;
- `is_primary`: true for the canton of the first x28 geolocation.
- There is one row per distinct canton; postal codes are not stored.

**`radar_job_tags`**: the x28 tags of each job as received.
- `job_id`, `tag_type` (`JOB`, `JOB_CLUSTER`, `SKILL`, `JOB_EXPERIENCE` or `LANGUAGE_SKILL`), `tag_id`: PK;
- `label` (the x28 name), `phrase` (the matched text), `level` (languages only), `position` (order in the x28 metadata).
- A tag repeated in one posting is stored once: the first occurrence, except that a language keeps its highest level.
- The tag map (`radar_source_tag_map`) turns these tags into occupations and skills, so a new or corrected mapping (step 5) is applied by re-projecting the stored tags, without a new ingest.

**`radar_job_skills`**
- `job_id`, `skill_id`, `origin` (`source`, `ai`, `inferred` or `manual`): PK;
- `requirement`: `required`, `preferred` or `unknown`. Inferred rows take the strongest requirement of their sources;
- `evidence`: the x28 `phrase` or the AI quote;
- `source_tag`: the x28 tag id;
- `inferred_from` text[].
- Hard and soft skills both live here; the skill's `kind` tells them apart.

**`radar_job_languages`**
- `job_id`, `language`, `origin` (`source`, `ai` or `manual`): PK;
- `min_level` → `radar_cefr_levels`;
- `requirement`;
- `evidence`.
- The view **`radar_job_languages_resolved`** gives one row per job and language, following the rules in §4.

### AI, verification and review

**`radar_job_fields`**: the three-value store, one row per job and scalar field.
- `job_id`, `field`: PK;
- `source_value` jsonb;
- `ai_value` jsonb, `ai_evidence`, `ai_confidence`;
- `manual_value` jsonb;
- `resolved_value` jsonb and `resolved_origin`: `source`, `ai`, `manual`, `rule` or `none`;
- `status`:
  - `agree`: both values are present and equal;
  - `refined`: the source gives a catch-all and the AI a specific value;
  - `ai_only`, `source_only`;
  - `conflict`: both values are present and different;
  - `none`: neither value is present.
- The resolve step copies resolved values into the `radar_jobs` columns, so metrics only read the star.

**`radar_enrichments`**
- `id` integer identity PK;
- `job_id`: the job that first asked for the enrichment, nullable; `run_id`;
- `model`, `prompt_version`, `text_hash`;
- `input_tokens`, `output_tokens`, `cost_usd`;
- `response` jsonb;
- `valid` boolean, `errors` jsonb;
- `created_at`.
- It doubles as the cache, keyed by text rather than by job: a unique valid row per (`text_hash`, `prompt_version`, `model`) means the same text is never sent twice to the same model, and duplicates with the same cleaned text share one enrichment.

**`radar_issues`**
- `id` integer identity PK;
- `job_id`, `kind` (`conflict`, `invalid_ai`, `consistency` or `unmapped_tag`), `field`. An `unmapped_tag` issue has no job; its field is `x28:<tag type>:<tag id>`;
- `detail` jsonb;
- `status`: `open`, `resolved` or `ignored`; `resolution`;
- `created_at`, `resolved_at`.
- There is at most one open issue per (`job_id`, `kind`, `field`), so re-runs do not pile up issues.

**`radar_spot_checks`**
- `id` integer identity PK;
- `job_id`, `field`, `item` (a skill id, a language code or a value), `subject` (`ai` or `source`);
- `verdict`: `right`, `wrong` or `missed`;
- `reviewer`: the staff id; `checked_at`;
- unique on (`job_id`, `field`, `item`, `subject`, `reviewer`).
- Written by `/review` (`lib/pipeline/review.ts`). Value fields (`is_it`, `role_family`, `entry_level`, `experience_min_years`, `education_level`, `remote`): the reviewer picks the correct value, which is stored as `item` (JSON) on the row of each subject: `right` when the subject gave it, `wrong` when it gave another value, `missed` when it gave none. x28 is scored only on `is_it`, `role_family` and `entry_level`. Lists (`skills`, `soft_skills`, `languages`; item = skill id or language code): every item the AI or x28 named is `right` unless the reviewer marks it `wrong`; a right item one subject did not name is `missed` for it. So the truth can be read back from the rows, and `lib/pipeline/evaluate.ts` scores any model against it, not only the one applied when the reviewer looked. A posting checked by several reviewers is scored once, with the verdicts of the first; a save is refused when the posting's AI or x28 values changed after the reviewer opened it.

## 4. Field origins and precedence

**Valid AI values.** An AI value counts only when the response matches the schema, every quote is found as whole words in the title or `text_clean` (after `normalize()`, so "Java" is not found in "JavaScript"; a quote with "…" counts when each part is found), and every id exists in the reference data. `is_it` and `role_family` must agree with each other (an IT answer with `rf:non-it` drops both), and experience above 25 years is dropped as a misreading. A value or list item that fails is treated as absent; the rest of the answer stays usable. A text whose answer fails a check is asked once more, with the problems listed; the answer with fewer problems is kept. Every job whose kept answer still lost something, or that got no usable answer, has an open `invalid_ai` issue (field null, detail: model and problems); it closes when a later answer passes.

**What the AI sees** (`lib/ai/enrich-job.ts`, prompt `enrich-1`): the title and `text_clean` of the first job with that text, and the allowed ids of role families, soft skills and education levels. It does not see x28's values, so that the comparison with x28 and the spot check measure two independent readings. Tools come back as names and are matched in code (`resolveToolNames` in `lib/pipeline/enrich.ts`): our aliases and ESCO labels, then the name without parentheses or a trailing version ("Django 4" → Django), then the compact spelling; names of spoken languages or soft skills are not tools. Names that match nothing go to `radar_unknown_terms` with the number of texts naming them.

| Field | Source value (x28) | AI value | Resolved |
|---|---|---|---|
| `is_it` | the family of the x28 occupation: `rf:non-it` gives false; a job without any JOB tag that maps to an occupation gives null | true or false, with a quote | manual; otherwise the value both agree on; otherwise the single value present; on conflict the AI value and an issue (§8 item 30). When neither exists: true (origin `rule`), because x28 tags the whole sample as IT |
| `role_family` | the family of the x28 occupation | a family id from the allowed list, with a quote | manual; if `is_it` is false, `rf:non-it`; agree → that value; x28 gives a catch-all or nothing and the AI a specific family → the AI value (`refined`); the AI family refines the x28 family (`refines`, §2) → the AI value (`refined`); two other specific families → the AI value and an issue (§8 item 30); nothing at all → `rf:other-it` (origin `rule`) |
| `occupation` | the primary JOB tag, mapped | none | primary = the first JOB tag that maps to an IT occupation, else the first that maps to any occupation: x28 also tags context words of a title as JOB ("ICT System Engineer Healthcare" carries "Pflegefachmann"), so a job is non-IT only when none of its JOB tags is IT. If the AI's family matches the family of another JOB tag of the same job, that tag becomes primary |
| `entry_level` | `seniority = JUNIOR` → true; null → null (null never means false) | true, false or unknown, with a quote | the first rule that applies: (1) manual; (2) resolved experience ≥ 3 years → false, plus a `consistency` issue if something says true; (3) a valid AI value; (4) rules on the title and resolved fields: a senior keyword → false, experience ≤ 1 → true, an entry keyword or "Lehrabgänger" phrase → true, experience ≥ 2 → false; (5) x28 JUNIOR → true; (6) otherwise null |
| `seniority` | the source's level word, mapped (JUNIOR → junior, INTERN → intern, TRAINEE → trainee, ASSISTANT → assistant, SENIOR → senior) | one label from the list, with a quote | manual, otherwise AI, otherwise the source; then made consistent with the resolved `entry_level`: an entry level outside the junior group becomes `junior` (rule); a not-entry level inside the junior group becomes `senior` when the title says so, else `mid` (rule). A manual value is never changed. The group is derived: intern, apprentice, trainee, assistant, junior → junior; mid → middle; senior, lead → senior |
| `experience_min_years` | none | a number with a quote | manual, otherwise AI, otherwise null. Vague phrases have fixed values: "erste Erfahrung" / "first experience" = 1, "mehrjährige" / "several years" / "plusieurs années" = 3, "langjährige" / "extensive" = 5. A range takes its minimum |
| `education_level` | none | the *minimum accepted* level, with a quote; `none` only when the text says so explicitly | manual, otherwise AI, otherwise null |
| `remote` | none | `onsite`, `hybrid` or `remote`, with a quote | manual, otherwise AI, otherwise null |
| `posting_language` | `language` | the detected text language | x28 when it is `de`, `fr`, `it` or `en`; otherwise AI; otherwise null and the flag `language_unknown`. The sample has 5 missing values and 1 `cy` |
| locations | `geolocations[].province`; country `LI` gives canton `LI` | none | x28 |
| company, workload, dates | x28 fields | none | x28 |
| `via_agency` | the company's `recruitmentagency` flag | none | rule: the x28 flag, or the company name in the agency list, or an agency phrase in `text_clean`. The first match is recorded as the reason |
| hard skills | mapped SKILL tags of kind `hard`, and mapped numeric JOB_EXPERIENCE tags | explicit tools, each with a quote and a requirement | the union of all origins, each row kept with its origin; then `inferred` rows from the closure |
| soft skills | mapped SKILL tags of kind `soft` | confirmations and additions | the union of all origins |
| languages | LANGUAGE_SKILL: ELEMENTARY → A2, GOOD → B2, NATIVE → C2 (approximate); requirement `unknown` | language, minimum CEFR level and requirement, with a quote | per language and attribute (level, requirement, evidence): the first value present in the order manual, AI, x28, so an AI answer without a level keeps x28's level. A language from only one source is kept, so the result is the union |

Keyword lists for the entry-level rules (entry: junior, entry level, Einsteiger, Berufseinsteiger, Quereinsteiger, graduate, Absolvent, trainee, Praktikum/intern, Lehrabgänger; senior: senior, lead, principal, head of, Leiter/Leitung) live in `config/entry-level.csv`, with a column saying whether a term is looked for in the title or in the text. Terms match whole words after `normalize()`, so "Leiter" does not match inside "Projektleiter". The earlier estimate of 4 conflicts in the junior subset counted such substrings ("Junior-Projektleiter"); with whole words the sample has no senior keyword in a junior title.

The resolve step lives in `lib/pipeline/resolve.ts` and runs from step 4 on, with x28 values and rules only; step 6 adds the AI values. After step 5, 343 of the 357 sample jobs have an x28 occupation and 35 of them are non-IT. The other 14 carry only generic JOB tags ("Projektleiter", "Berater") or roles without an ESCO occupation ("DevOps Engineer", "Cloud Spezialist"); they stay IT by `rule` until the AI decides in step 6.

## 5. From x28 to the model (adapter)

| x28 field | Target |
|---|---|
| `id` | `radar_jobs.external_id`, id `x28:<id>` |
| `title`, `url`, `created`, `updated`, `deleted` | `radar_jobs`. A boolean `deleted: true` is a removed posting. In the archive `deleted` is the date the posting closed: it is read as `closedAt` (stored from step 3 of docs/data-pipeline-plan.md) and the job still counts |
| `language` | x28 value of `posting_language` |
| `plaincontent` (the first sample) or `content` (the archive, HTML turned into text by `lib/sources/html.ts`) | PII stripped → `text_clean` 🔒; the original stays only in `radar_raw_records` |
| `company.id`, `name`, `uid`, `recruitmentagency`, `size`, `metadata` (INDUSTRY, MARKET) | `radar_companies` |
| `company.addresses` | not used: a company address is not a job location |
| `geolocations[]` | `radar_job_locations`, one row per distinct `province` |
| `location` (free text) | not used; `geolocations` is authoritative |
| `workquota.minimum`, `maximum` | `workload_min`, `workload_max` |
| `metadata` (every tag) | `radar_job_tags`, as received; the rows below say what each tag type becomes once it is mapped |
| `metadata` JOB | occupation candidates, in x28 order → x28 value of `occupation` |
| `metadata` JOB_CLUSTER | not used for classification: 356 of 357 postings carry "Informatiker-Jobs" |
| `metadata` SKILL | `radar_job_skills`, origin `source`, evidence = `phrase` |
| `metadata` JOB_EXPERIENCE, numeric id | `radar_job_skills` (hard), origin `source`, requirement `unknown` |
| `metadata` JOB_EXPERIENCE, `NOGA2008/…` id | not used in the MVP (176 occurrences) |
| `metadata` LANGUAGE_SKILL | `radar_job_languages`, origin `source`; the tag id is already the ISO code |
| `seniority` | x28 value of `seniority` (the finer label); `entry_level` is derived from it by the rules above |
| `sample` | `radar_jobs.sample` |
| `origin` (WEBSITE, PORTAL, UNKNOWN) | not used |
| `metadata` EDUCATION (archive only) | skipped; the education level comes from the AI |

The adapter reads two shapes of the same export (docs/data-pipeline-plan.md step 2): a JSON array with lower-case names (the first sample), and one posting per line with camel-case names (`workQuota`, `metaData`, `locations`, `recruitmentAgency`; the archive). Keys are compared in lower case. A language word `undefined` is no language.

Observation to confirm with x28: SKILL tag ids below 1,000 (94 distinct in the sample, for example 213 "Teamfähigkeit") are x28's list of soft skills, and the larger ids are competences. Step 5 maps 90 of the 94 to our soft-skill catalogue; "Selbstverwirklichung", "Fachkompetenz", "Hygienebewusstsein" and "Nachhaltigkeitsorientierung" have no counterpart (reviewed, no concept).

## 6. Cleaning rules

- **PII.** Regular expressions (`lib/pipeline/pii.ts`) replace e-mail addresses with `[EMAIL]` and phone numbers with `[PHONE]`. This happens before `text_clean` is stored and before any AI call. Contact names are not extracted; `text_clean` stays private.
  - E-mail: `name@firma.ch`, `name (at) firma.ch` and the typo `name@firma .ch`.
  - Phone: international numbers with `+` or `00` (also right after a word, as in "Telefon+41…"), and Swiss national numbers with exactly ten digits (`044 123 45 67`, `079/123 45 67`, `0800 800 800`). Dots do not separate national numbers, so dates such as `01.12.2025` stay.
  - In the sample: e-mail addresses in 154 texts, phone numbers in 74.
- **Duplicates.**
  - The same x28 id in a later file updates the same job; it is not a duplicate.
  - Jobs with the same normalised title, company and created date (Europe/Zurich) form a group. The earliest-created job is canonical, with the smallest id breaking ties; the others get `duplicate_of`.
  - With `normalize()` the sample has 8 groups and 9 extra rows, as the plan says.
  - The groups are recomputed over every job of the source on each ingest, so a changed title can also end a pair.
- **Flags.** They are recomputed for every job of the source on each ingest, at the latest as-of date of all ingests.
  - `stale`: `created_at` is more than 365 days before the as-of date (164 jobs in the sample).
  - `multi_region`: more than 3 distinct cantons (13).
  - `no_location`: no geolocation (90).
  - `language_unknown`: see `posting_language`.
- **Outside the universe:** `deleted` (0 in the sample), duplicates and `is_it = false`.

## 7. Re-runs

- **Ingest:**
  - raw records are upserted by (`source`, `external_id`, `payload_hash`);
  - jobs and companies are upserted by id. An older version of a posting (earlier `updated`) never overwrites a newer one, but its `first_seen` and `last_seen` still move;
  - per job, rows with origin `source` in the bridge tables, and the job's tags and locations, are replaced. AI and manual rows are untouched, and inferred rows are recomputed;
  - the x28 values in `radar_job_fields` are rewritten and the touched jobs are resolved again.
- **Enrich:** a text is skipped when a valid enrichment exists for its (`text_hash`, `prompt_version`, `model`); `--force` asks again and marks the earlier answer invalid. A text without a usable answer is asked again on the next run. Applying a model (the default; `--no-apply` only stores answers for comparison) rewrites the AI values of every x28 job from that model's answers, replacing any other model's, then recomputes inferred skills and resolves again, in one transaction.
- **Map:** reviewed rows are reloaded from `config/x28-tag-map.csv`, automatic rows are kept (or redone with `--refresh`), and every x28 job is re-projected (x28 skill rows, the x28 values of occupation, family and IT status, inferred skills) and resolved again, in one transaction. Nothing is ingested again.
- **Resolve:** a pure function of the x28 values, the valid AI values, the manual values and the configuration. It can be re-run at any time.
- **ESCO sync:** upserts by URI.

## 8. Decisions confirmed in review (changes to plan §5–7)

The user accepted all of them on 2026-12-09.

1. **Text ids with prefixes** instead of numeric ids (§1).
2. **`radar_role_family_catalog`** is a new table, instead of extending Human's `radar_role_families`. Adding our 17 families to Human's table would change the Data Studio role list and the overview's tracked-role count, which D9 wants untouched until the merge.
3. **`radar_skills`** gains `parent_id`, the tree used for drill-down, and `canonical_id`, which stops ESCO and catalogue concepts being counted twice. `category_id` is dropped: the category is the root of the `parent_id` chain.
4. **`radar_jobs`:**
   - `seniority` was dropped here (x28 only ever gave JUNIOR) and came back in migration 006 with `seniority_group` and `closed_at`, once the archive showed intern, trainee and assistant levels (docs/data-pipeline-plan.md step 3);
   - `via_agency`, `agency_reason` and `duplicate_of` are added;
   - the universe is a view.
5. **`radar_job_locations`** has one row per distinct canton, with a location count; postal codes are not stored.
6. **`radar_job_fields`** gains `manual_value` and the statuses `refined` and `none`. Migration 007 later renamed `x28_value` to `source_value`, the origin `x28` to `source` (skills, languages, `resolved_origin`), the status `x28_only` to `source_only`, `agency_reason` `x28_flag` to `source_flag` and the spot-check subject `x28` to `source`, because jobs now come from many sources. `radar_aliases.origin` keeps `x28`: it names the catalogue an alias came from (docs/data-pipeline-plan.md step 4).
7. **The enrichment cache key** includes the model, so that 2–3 models can be compared on the same texts.
8. **`radar_spot_checks`** gains `subject` and the verdict `missed`, so that recall can be measured.
9. **Languages are a union.** Plan §7 says "AI beats x28 for languages". Here the AI wins on level and requirement, but a language that only x28 found is kept.
10. **The entry-level decision order** is in §4. Experience of 3 years or more overrides an entry-level signal.

Decided after step 3 (accepted by the user on 2026-12-09):

11. **Role-family members.** The 49 members in `config/role-family-members.csv` are accepted as drafted, including the debatable ones: "computer scientist" (a generic title) → Other IT, CNC programmer and ISCO 3521 (broadcast and audio-visual technicians) → Non-IT, ICT sales roles and ICT trainer → Other IT, IT auditor → IT Security, ICT application configurator → ERP/SAP Consultant.
12. **Families without ESCO occupations** (Full-Stack, Cloud/DevOps) are reached through `refines` (§2), so the AI refines an x28 family instead of contradicting it.

Decided in step 5 by Claude on the user's behalf (2026-12-09); the user can spot-check them in `config/x28-tag-map.csv`:

13. **Soft-skill catalogue and kind.** `config/soft-skills.csv` is new (§2). ESCO transversal skills that it does not cover count as hard, under "Other professional skills".
14. **The IT occupation of a job's JOB tags decides** (§4), because x28 tags context words of titles as JOB tags.
15. **Generic JOB titles get no occupation** (Projektleiter, Projektmanager, Projektassistent, Manager, Berater, Assistent, Sachbearbeiter, Analyst, Techniker, Ingenieur), so they never make a job non-IT; the AI decides in step 6. The same holds for roles ESCO lacks (DevOps Engineer, Cloud Spezialist, Scrum Master, Mediamatiker).
16. **Debatable JOB mappings:** "Systemingenieur" → ICT system administrator (ESCO has no IT systems engineer); ERP and SAP consultants (SAP-Berater, Abacus-Berater, ERP Consultant) → ICT application configurator, the ERP/SAP family; "Data Engineer" → data warehouse designer; "SPS Software-Ingenieur" (PLC programming) → automation engineer, so non-IT like CNC programming; "Telematiker" → telecommunications technician, non-IT; "Business Analyst" → ICT business analyst.
17. **No confidence threshold.** The AI's confidence is poorly calibrated (many right answers at 0.4–0.5), so every automatic mapping is used. Frequent tags were reviewed instead, and low-confidence ones are listed on `/quality`.

Decided in step 6 by Claude on the user's behalf (2026-12-09):

18. **The AI does not see x28's values** (plan §7 lists them as input). Independent readings make the comparison with x28 and the spot check meaningful, and they keep x28 tags from steering the answer.
19. **Tools come back as names, not catalogue ids.** Sending the whole technology catalogue with every posting would cost more than the posting itself; names are matched in code (§4), and what stays unmatched is listed on `/quality`.
20. **One answer per text, not per job.** Jobs with the same cleaned text share it; the first job's title goes with the text.
21. **No confidence values.** The enrichment schema asks for quotes instead of confidences (`ai_confidence` stays empty): a quote can be checked, a confidence cannot (see item 17).

Decided in step 7 by Claude on the user's behalf (2026-12-09):

22. **The reviewer picks the correct value** of each value field instead of marking the AI and x28 values right or wrong, and the value is stored as the item. Both subjects are scored from one answer, and models enriched later are scored on the same truth.
23. **List items count as right unless marked wrong.** Marking only errors keeps 20 postings within 30–40 minutes (about 15 items per posting); the page asks the reviewer to read every item. Recall is measured against the right items either source named, not against everything in the text.
24. **The sample** is 20 enriched postings in strata: 3 IT conflicts, 3 role-family conflicts, 2 disputed entry levels, 3 non-German, 4 from the junior and 5 from the general part of the x28 sample, each picked in a fixed order (md5 of the id). Postings someone has checked stay in it.

Decided in the step 7 spot check, which the user delegated to Claude (2026-12-09). The verdicts are stored under the reviewer `claude`: the accuracy figures are Claude's reading of the 20 texts, not an independent human check. Anyone can re-check a posting on `/review`.

25. **The text decides, not the title.** x28:36224486 has the title of an IT management job, but its text describes a seasonal cashier job, so it was judged non-IT.
26. **A page with several jobs** (x28:30496483) is judged on the section for the job in the title.
27. **PLC programming stays non-IT** (item 16), so x28:35548204 was judged non-IT.
28. **"IT training or several years of experience" counts as entry level** (x28:34292900): a trained beginner can apply. So does "erste Erfahrung oder grosses Interesse" (x28:31828587): no experience is strictly required, and no minimum is recorded.
29. **What makes a list item wrong:**
    - an ESCO skill matched on one word with another meaning ("Revisionen", an overhaul, as "conduct financial audits"; crane "Überwachungssysteme" as "monitor surveillance equipment");
    - project management for a junior who only helps with projects;
    - a category or tool the text does not ask for (ITSM tools for a developer, databases for a support job);
    - a language x28 lists that the text never mentions.
    Soft skills count as right when the text names the quality, even in other words ("speditiv" as organisational skills).

Decided by the user on 2026-12-09, after the step 7 spot check (`docs/restructure-plan.md` R6):

30. **The AI wins `is_it` and `role_family` conflicts.** It replaces "x28 wins (provisional)". In the spot check the AI was right on the IT status for 95% of the postings, x28 for 85%; on the role family the AI scored 95%, x28 65%. The conflict issue is still recorded, so a person can overrule either side.
