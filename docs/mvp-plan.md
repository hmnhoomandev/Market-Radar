# Market Radar MVP: skeleton plan

Status: agreed on 2026-12-09. Branch: `feature/mvp-skeleton`, created from `fix/update-nextjs-security` (Next.js 16.5.1).
The plan builds one end-to-end path through every layer:

1. x28 data is loaded.
2. It is cleaned and matched to ESCO-based reference data.
3. AI enriches and checks it.
4. It is stored in a star schema.
5. Ten metrics are computed from that schema.
6. A cross-filtered dashboard shows them.

New sources and metrics are added later using the same patterns.

## 1. Goal and scope

**Goal:** an MVP that shows a working architecture: structure, loading, cleaning, AI verification, metric calculation and visualisation. It is built on one source, the x28 sample of 357 postings, processed thoroughly.

**In scope**
- **Reference data as the backbone.** ESCO occupations and skills come in through an API sync, with a "Sync" action. We add our own technology catalogue with a hierarchy and our own role families. Further reference lists cover languages with CEFR levels, education levels, cantons, NOGA industries and agencies.
- **x28 sample.** It is loaded and cleaned (PII stripped, rules applied), and its tags are mapped to the reference data.
- **AI through OpenRouter.** The AI extracts concrete tools, languages, experience, education and entry-level signals, each with a quote from the text. Code checks every answer. Conflicts with x28 go to a review queue.
- **Spot-check** of 20 postings, which gives a measured AI accuracy figure.
- **Ten metrics** with one shared filter.
- **`/explorer` dashboard** with cross-filtering ("like Power BI") and a canton map.
- **Data-quality page** covering mapping coverage, exclusions, conflicts and AI accuracy.

**Out of scope for the skeleton** (added later using the same patterns)
- The x28 API connector; the skeleton reads a file.
- BFS, SEM, Fedlex, Curia Vista and ITBoard.
- Digests on real data, forecasts and salaries.
- Merging editor corrections in Data Studio with the new tables.
- CH-ISCO-19. We decided against it: ESCO already carries ISCO-08 codes, so BFS can be linked later through the ISCO code.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | **ESCO is the single taxonomy** for occupations and skills, with labels in EN, DE, FR and IT. CH-ISCO-19 is not used. |
| D2 | **ESCO is synchronised through its public API**, not a file download. A "Sync" action pulls a new version. |
| D3 | **AI runs through OpenRouter**, an OpenAI-compatible API. The key is `OPENROUTER_API_KEY` in `.env.local`; the model is set in configuration. Human's OpenAI adapter (`lib/ai-extraction.ts`) is left untouched. In the OpenRouter privacy settings, disallow providers that may train on inputs. |
| D4 | **Processing x28 text with AI is an internal test** until x28 confirms licence terms. |
| D5 | **Division of work between x28 and AI:** x28 provides occupation, general competencies, soft skills, canton, company and workload. AI provides concrete tools and technologies, spoken languages with level, experience, education and the entry-level signal. AI also checks x28's role and IT classification. |
| D6 | **The skill hierarchy belongs to the reference data, not to the AI.** The AI extracts only explicit mentions, each with a quote (for example "PostgreSQL"). The reference data infers parents (PostgreSQL ⇒ SQL ⇒ Databases). Explicit and inferred records are stored separately. |
| D7 | **Every analysed field keeps three values:** `x28`, `ai` (with evidence and confidence) and `resolved` (with its origin). Per-field precedence rules are in §7. |
| D8 | **Role families are curated groups of ESCO occupations** with English names. ESCO's own grouping is ISCO unit groups, which is too coarse; for example, ISCO 2511 "Systems analysts" contains data scientist. |
| D9 | **New tables sit next to Human's `radar_postings`.** The demo, Data Studio, sign-in and design keep working. Merging comes after the MVP. |
| D10 | **The entry-level toggle is off by default.** The dashboard shows the whole market plus the entry-level share, and one click switches to entry-level only. |
| D11 | **Git workflow:** work stays on the local branch with one commit per step. **Nothing is pushed without the user's explicit permission.** A pull request goes to Human later. |
| D12 | **x28 data never goes into Git.** It lives in `vendor-data/x28/`, which is already ignored. Tests use synthetic fixtures only. |
| D13 | **Every dashboard view of this data is labelled "x28 test sample".** The sample is 200 junior-filtered postings plus 157 general ones, so shares such as "% entry-level" say nothing about the real market. |

## 3. Architecture

```
vendor-data/x28/*.json (not in Git)            ESCO API (Sync)
        │ npm run pipeline -- ingest x28 <file>        │ npm run taxonomy -- sync esco
        ▼                                              ▼
[1] RAW        radar_raw_records (as received, hash)   radar_occupations / radar_skills / aliases
        ▼                                              ▲
[2] CLEAN      x28 adapter → PII strip → rules         │ own catalogues (config/*.csv, in Git):
               (IT/non-IT, agency, canton, dedupe,     │ tech hierarchy, role families, agencies,
                stale, language)                       │ languages, education, cantons, NOGA
        ▼                                              │
[3] NORMALIZE  x28 tags → reference IDs (exact → alias → candidates + AI → review)
        ▼
[4] ENRICH     OpenRouter: explicit tools / languages / experience / education / entry-level,
               each with a quote → code checks → inference through the hierarchy →
               x28 / ai / resolved → conflicts → radar_issues
        ▼
[5] STAR       radar_jobs (fact) + dimensions + bridge tables (skills, languages, locations)
        ▼
[6] METRICS    lib/metrics: 10 functions, one shared filter → SQL
        ▼
[7] UI         /explorer (cross-filter through URL params, canton map) + /quality
```

Code layout (new code only; Human's code stays where it is):

```
config/            role-families.csv, role-family-members.csv, tech-skills.csv (hierarchy),
                   skill-implications.csv, agencies.csv, agency-phrases.csv, languages.csv,
                   cefr-levels.csv, education-levels.csv, cantons.csv, regions.csv, nogas.csv,
                   x28-industries.csv, entry-level.csv (keywords), soft-skills.csv,
                   x28-tag-map.csv (reviewed tag mappings);
                   all CSV, `#` starts a comment
db/                001.sql (Human's), 002_reference.sql, 003_pipeline.sql, ...  (runner applies all in order)
lib/domain/        types and contracts: Job, Skill, Occupation, SourceRef, Filter
lib/taxonomy/      esco-client.ts, esco-sync.ts, catalogues.ts, implications.ts, normalize.ts, csv.ts,
                   lookup.ts, candidates.ts (local candidate search), status.ts
lib/pipeline/      x28/adapter.ts, x28/project.ts (tags → star), pii.ts, rules/*.ts, mapping.ts, load.ts,
                   enrich.ts (AI runs, applying answers, model comparison), review.ts (spot-check sample and
                   verdicts), evaluate.ts (accuracy),
                   resolve.ts (x28 / AI / manual → resolved), runs.ts, sql.ts, status.ts
lib/ai/            openrouter.ts (client), map-tags.ts (tag mapping prompts), enrich-job.ts (prompt + schema),
                   verify.ts
lib/metrics/       filter.ts, one file per metric, index.ts
app/explorer/      dashboard page; app/quality/ data-quality page; app/review/ spot-check page
scripts/           pipeline.ts, taxonomy.ts, evaluate.ts
tests/             synthetic fixtures only
```

## 4. Reference data

### 4.1 ESCO through the API

The API was verified with live calls on 2026-12-09.

- **Base URL:** `https://ec.europa.eu/esco/api`. It is public and needs no authentication. The service logs calls.
- **Bulk listing**
  - Occupations: `GET /resource/occupation?isInScheme=http://data.europa.eu/esco/concept-scheme/occupations&language=en&limit=100&offset=N`. Total: **3,561**: 2,942 occupations plus 619 ISCO groups (URIs `/isco/C…`).
  - Skills: `GET /resource/skill?isInScheme=http://data.europa.eu/esco/concept-scheme/skills&language=en&limit=100&offset=N`. Total: **14,158**, including skill groups such as `S1.2`, which the sync skips. Loaded on 2026-12-09: 13,499 skills (13,046 hard, 108 soft, 345 language).
- **Paging:** `offset` is a **page index**, not a record offset. `limit=100` works; `limit=500` fails because the request header is too large.
- **Known server bug:** some pages return HTTP 500 "More than one value found for field 'hasSkillType'" (on 2026-12-09: 7 of 142 skill pages and 4 of 36 occupation pages).
  - Smaller pages do not isolate the bad records, because the record order changes with the page size.
  - What the sync does instead: list every concept URI through `/search?full=false`, fetch the missing ones by URI in batches of 20 (`/resource/{kind}?uris=…`), retry a failing batch one record at a time, and fetch a record that still fails through `/resource/concept?uri=…`.
  - `/resource/concept` returns labels, description, code and schemes, but no skill type, reuse level, ISCO link or skill links. The sync takes the ISCO group from the code (`2142.1` → `2142`) and lists these records as `partial` in the report (10 on 2026-12-09).
  - Narrower occupations (code `2514.2.2`) have no ISCO link of their own either; their ISCO group also comes from the code.
  - A full sync takes about 25 minutes and about 580 requests.
- **One occupation resource includes:**
  - `preferredLabel` in **28 languages**;
  - `alternativeLabel` per language (DE example for data scientist: "Datenwissenschaftler", "Datenwissenschaftlerin", "Data Scientist");
  - `code` (for example `2511.3`) and `_links.broaderIscoGroup` (ISCO `2511`, "Systems analysts");
  - `_links.hasEssentialSkill` (23 for data scientist) and `_links.hasOptionalSkill` (16).
- **Search:** `GET /search?language=de|en&type=occupation|skill&text=...&limit=..&full=false`. The sync uses it to fill gaps. Step 5 searches for mapping candidates locally instead, over the loaded ESCO labels and our catalogues (data-model §2).
- **Tech coverage**
  - Present in ESCO: "SQL", "SQL Server", "NoSQL", "database management systems", "PostgreSQL", "Python (computer programming)".
  - Missing: "Power BI", "Microsoft Azure".
  - So we need **our own tech layer**, linked to ESCO where a match exists.
- **Concept schemes** exist for ISCO, skill type (knowledge or skill/competence), skill reuse level, transversal skill groups and language skills (`skill-language-groups`). Transversal skills are close to soft skills. Language skills are also marked transversal, so the language scheme is checked first.
- **Sync result:** stored in `radar_taxonomy_versions` (source, version or date, counts, failed records). Re-running it is safe: rows are upserted by URI.

### 4.2 Our own reference data (in Git)

- **Role families** (`config/role-families.csv`, members in `config/role-family-members.csv`). Each family has an English name and a list of ESCO occupation URIs and/or ISCO codes. The initial 15 are listed below; the ESCO occupations behind each one are confirmed in step 3.
  - Development: Software Developer, Web/Frontend Developer, Full-Stack Developer, Mobile Developer.
  - Data: Data Analyst/BI, Data Engineer, Data Scientist/AI.
  - Infrastructure and support: IT Support/Service Desk, System & Network Engineer, Cloud/DevOps Engineer, IT Security.
  - Other IT roles: QA/Test, ERP/SAP Consultant, Business Analyst, UX/UI Designer.
  - Two buckets for everything else: "Other IT" and "Non-IT".
- **Technology catalogue** (`config/tech-skills.csv`) with three levels:
  - **Category** (about 12): Databases, Programming languages, Web frameworks, Cloud, DevOps & CI/CD, Data & BI, OS & infrastructure, Networking, ITSM & support tools, Office & collaboration, Security, ERP.
  - **Skill** (about 40): for example SQL / relational databases.
  - **Tool** (200–300): PostgreSQL, Microsoft SQL Server, Oracle Database, MySQL, …
  - Each row has an optional ESCO URI.
  - `config/skill-implications.csv` holds the inference rules, for example tool ⇒ skill ⇒ category, and "PostgreSQL ⇒ SQL".
- **Hard or soft.** Soft skills are our soft-skill catalogue (`config/soft-skills.csv`, 32 entries) and the ESCO transversal skills it covers. Other ESCO transversal skills, knowledge items and skill/competence items count as hard. Spoken languages form a separate kind.
- **Other lists**
  - Languages: ISO 639-1 codes DE, FR, IT, EN plus others; CEFR levels A1–C2.
  - Education: EBA, EFZ, HF, FH/University Bachelor, Master/PhD, mapped to ISCED 2011.
  - Seniority: entry, junior, mid, senior. **Entry-level** means one of three things:
    - explicit junior/entry/graduate/trainee/Quereinsteiger;
    - "Lehrabgänger willkommen";
    - a minimum of 1 year of experience or less, with no "senior/lead" in the title.
  - Cantons: 26 cantons plus LI (Liechtenstein, present in x28), with BFS number and the 7 BFS large regions.
  - NOGA 2008 sections, plus a map from the 32 x28 industries to those sections.
- **Agencies** (`config/agencies.csv`, phrases in `config/agency-phrases.csv`): the x28 `recruitmentagency` flag, plus a name list, plus phrases such as "im Auftrag unseres Kunden", "pour notre client" and "on behalf of our client".
- **Aliases** (`radar_aliases`): every spelling of a concept in any language points to one concept ID.
  - Sources are ESCO alternative labels, x28 tag names, our additions and AI suggestions.
  - Matching uses `normalize()`: lower case, diacritics removed, hyphens, dots and spaces unified, gender forms such as "/in", ":in", "*in" and "(m/w/d)" removed, and percentages removed from titles.

### 4.3 Mapping x28 tags

Tag counts in the 357-posting sample:

| x28 tag type | Distinct tags | Seen only once | Tags covering 80% of occurrences |
|---|---|---|---|
| SKILL | 1,607 | 1,061 | 687 |
| JOB_EXPERIENCE | 634 | 376 | 333 |
| JOB | 147 | 65 | 64 |
| JOB_CLUSTER | 66 | | |
| Company INDUSTRY | 32 | | |

Mapping cannot be done by hand. The process (details in data-model §2):
1. Reviewed rows from `config/x28-tag-map.csv`, in Git, which always win.
2. Exact or alias match against ESCO and catalogue labels and aliases, also with spaces removed.
3. Local candidates (up to 14), with AI search terms in ESCO style; the AI picks one or answers "none".
4. Review of frequent tags and low-confidence matches only, written to `config/x28-tag-map.csv`.
5. The long tail is accepted with `reviewed=false`.

The result is a coverage report (run report and `/quality`): the share of tags and of occurrences mapped, by method and confidence.

## 5. Database (draft; all tables prefixed `radar_`)

`lib/db.ts` currently applies only `db/001.sql`. We change it to apply every `db/NNN_*.sql` in order, keeping each one idempotent.

**Reference tables**
- `taxonomy_versions`: id, source (`esco` or `radar`), version, synced_at, stats jsonb, failures jsonb.
- `isco_groups`: code, level, parent_code, label_en, labels jsonb.
- `occupations`: id, uri, isco_code, esco_code, label_en, labels jsonb (de/fr/it/en), alt_labels jsonb, description_en, status.
- `occupation_skills`: occupation_id, skill_id, relation (essential or optional).
- `skills`: id, uri (nullable), origin (`esco` or `radar`), label_en, labels, alt_labels, skill_type, reuse_level, kind (`hard`, `soft`, `language` or `other`), category_id, level (`category`, `skill` or `tool`).
- `skill_implications`: skill_id, implies_skill_id.
- `role_families`: extends Human's table with id, label_en, sort. `role_family_occupations`: family_id, occupation_id or isco_code.
- `aliases`: concept_type, concept_id, alias, alias_norm, lang, origin, reviewed.
- `languages`, `education_levels`, `cantons`, `regions`, `industries` (NOGA), `agencies`, `agency_phrases`.
- `source_tag_map`: source, tag_type, tag_id, tag_label, concept_type, concept_id, method (exact, alias, ai or manual), confidence, reviewed, taxonomy_version.
- `unknown_terms`: term, term_norm, concept_type, count, first_seen, suggested_concept_id, status.

**Pipeline tables**
- `pipeline_runs`: id, kind (`ingest`, `map`, `enrich`, `sync` or `evaluate`), source, started_at, finished_at, status, stats jsonb, warnings jsonb.
- `raw_records`: source, external_id, run_id, payload jsonb, payload_hash, fetched_at. These are private and contain PII; this is the only place raw text lives.

**Star schema**
- `companies`: id, source_company_id, uid (CHE…), name, is_agency, agency_reason, size_class, industry_code.
- `jobs` (the fact table), with these columns:
  - identity and source: id, source, external_id, url, title, posting_language;
  - dates: created_at, updated_at, first_seen, last_seen, deleted;
  - classification: company_id, occupation_id, role_family_id, is_it, is_entry_level, seniority;
  - conditions: workload_min, workload_max, remote, experience_min_years, education_level_id;
  - housekeeping: quality_flags text[], text_clean (PII-stripped, private), text_hash, sample.
- `job_locations`: job_id, canton, region, postal_code, is_primary.
- `job_skills`: job_id, skill_id, origin (`source`, `ai`, `inferred` or `manual`), explicit bool, requirement (`required`, `preferred` or `unknown`), evidence, inferred_from.
- `job_languages`: job_id, language, min_level (CEFR), requirement, origin, evidence.

**AI and verification tables**
- `job_fields`: the three-value store. Columns: job_id, field, source_value, ai_value, ai_evidence, ai_confidence, resolved_value, resolved_origin, status (`agree`, `ai_only`, `source_only` or `conflict`).
- `enrichments`: job_id, run_id, model, prompt_version, text_hash, response jsonb, valid, errors jsonb. This also caches results: the same text_hash and prompt_version are never sent twice.
- `issues`: id, job_id, kind, field, detail, status, resolution.
- `spot_checks`: job_id, field, item, verdict, reviewer, checked_at.

Marts for history and trends come after the MVP. For the skeleton, cross-filtering runs live SQL over the star schema, which is fast enough for tens of thousands of rows.

## 6. x28 loading and cleaning rules

These rules come from the sample analysis:

- **Adapter.** It flattens the nested JSON into the fields the pipeline needs:
  - `company.*`;
  - `geolocations[].province`, which already holds the canton code;
  - `metadata[]` by type: JOB, JOB_CLUSTER, SKILL, JOB_EXPERIENCE, LANGUAGE_SKILL;
  - `workquota`, `language`, `created`, `updated`, `deleted`;
  - the sample flag (`junior`, `general` or `both`).
- **PII.** Regular expressions remove emails (found in 46% of texts) and phone numbers (found in 11–24%) before storage and before any AI call. Contact names are never extracted.
- **IT or non-IT.** JOB IDs are checked against the occupations of the role families. About 5% of the sample is non-IT (Mechatroniker, Automechaniker, "Administration und Empfang"), even though x28 tags all of it "Informatiker-Jobs". The JOB_CLUSTER tag therefore cannot be used as the filter.
- **Agency.** The x28 flag, plus the agency list, plus the phrases. In the junior sample, **67%** of postings come from agencies; ONE Agency (55) and myitjob (33) dominate.
- **Location.** 34% of junior postings (68) list more than 3 *locations* (myitjob alone accounts for 22), but mostly within one canton: only 4 junior postings (13 of 357 overall) list more than 3 distinct cantons. 56 junior postings (90 overall) have no location. National counts count a posting once; canton counts count it in each canton; a posting with no location goes to "unknown". Postings with more than 3 distinct cantons get the flag `multi_region`.
- **Stale postings.** The median age of junior postings is 476 days, yet every posting was updated in Nov–Dec 2026. Postings older than 12 months get the flag `stale`. Whether to exclude them is a filter option.
- **Duplicates.** Same x28 id, or same normalised title, company and date. The sample has 8 groups and 9 extra rows. The x28 `duplicategroup` field is requested for later.
- **Seniority.** `JUNIOR` appears only in the junior sample; in the general sample the field is always null. **Null means "unknown", not "not junior".**

## 7. AI enrichment and verification (OpenRouter)

- **Client** (`lib/ai/openrouter.ts`): OpenAI-compatible chat completions, the model from configuration, JSON schema output where the model supports it, a timeout, retries, and a token and cost log per run.
- **Input:** the cleaned text (PII stripped), the x28 fields after mapping, and the list of allowed IDs (role families, tech catalogue, languages, education levels).
- **Output per posting**
  - `is_it` and `role_family`, both with evidence;
  - `entry_level` (true, false or unknown), with evidence;
  - `tools[]`: catalogue ID or a new term, each with an exact quote and required or preferred;
  - `languages[]`: language, minimum CEFR level, required or preferred, each with a quote;
  - `experience_min_years` and `education_level`, both with quotes;
  - `remote`, with a quote;
  - `soft_skills[]`, which only confirms or adds to the x28 soft skills.
- **Checks done by code**
  - the response matches the schema;
  - **every quote appears in the text** (after normalisation);
  - every ID exists in the reference data;
  - the answer is consistent (for example, entry-level with 3 or more years of experience is a conflict).
  - A failed check means one retry, then an issue.
- **Inference.** Explicit tools are expanded through `skill_implications` into skills and categories, stored with `origin=inferred` and `inferred_from`.
- **Precedence for `resolved`**
  - manual beats AI with a verified quote;
  - AI beats x28 for languages, experience, education, entry-level and tools;
  - x28 beats AI for canton, company and workload;
  - for role and IT status, agreement is accepted and disagreement goes to `issues`;
  - for skills, the x28-mapped skills and the AI skills are combined, each keeping its origin.
- **Cost.** About 2.5k input tokens and 0.4k output tokens per posting. The whole sample, including tag-mapping calls, costs a few dollars. Two or three models are compared on the sample, and the cheapest one that passes the spot-check is chosen.
- **Spot-check** (`/review`). The user marks 20 stratified postings right or wrong per item, with quotes highlighted in the text. The result is the accuracy for tools, languages, entry-level and role, shown on `/quality`, for both the AI and x28.

## 8. The ten metrics

Every metric takes one shared filter:
- period;
- cantons;
- role families and occupations;
- skills, at category, skill or tool level;
- spoken language;
- company;
- entry-level only;
- exclude agencies;
- exclude stale postings.

Every metric returns its value, its base and a source reference (source, as-of date, sample label).

| # | Metric | Definition | Visual |
|---|---|---|---|
| 1 | Postings and entry-level share | Count of distinct jobs; count and % flagged entry-level (unknown is shown separately) | KPI cards |
| 2 | Postings by canton | Jobs per canton (multi-canton jobs counted in each canton, once nationally) plus "unknown" | Swiss canton map plus list |
| 3 | Top occupations / role families | Jobs per role family, drilling down to ESCO occupation, with entry-level share | Horizontal bars |
| 4 | Top hard skills | % of jobs with the skill (explicit plus inferred at category and skill level; explicit only at tool level), drill-down category → skill → tool | Bars with % |
| 5 | Top soft skills | % of jobs, from mapped x28 tags plus AI | Bars with % |
| 6 | Spoken-language requirements | % by combination (DE only, DE+EN, EN only, FR, …) plus the KPI "German not required" | Bars plus KPI |
| 7 | Top employers | Jobs per company, direct employers by default (agencies via toggle); a click filters everything | Table or bars |
| 8 | Demand over time | New jobs per month by `created`, with change versus the previous period (on the sample this is illustrative only) | Columns or line |
| 9 | Rising and falling skills and roles | Change in share between two periods, shown only when the base is large enough | ↑/↓ list |
| 10 | Entry barrier | % by minimum experience (none or ≤1, 2–3, 4+, unknown) and by education (none, EFZ, HF/FH/Uni, unknown) | Bars |

## 9. Dashboard

- **`/explorer`** is one page with ten panels. The filter state lives in the URL, as in Human's existing pattern, so filtered views can be shared as links.
  - Clicking any bar, map region or table row sets a filter, and every panel recomputes.
  - An active-filter bar shows removable chips.
  - Multi-select is supported.
  - The entry-level, agency and stale toggles sit in the header.
- **Canton map:** open swisstopo canton boundaries, simplified and shipped as a static asset. Its licence must be checked in step 9.
- **Every panel** has a footer giving source, as-of date and "x28 test sample".
- **`/quality`** shows:
  - pipeline run reports;
  - taxonomy sync status;
  - tag-mapping coverage;
  - exclusions with their reasons;
  - AI/x28 agreement per field;
  - spot-check accuracy;
  - open issues.
- The existing pages and the demo data stay as they are.

## 10. Steps

Each step ends with a commit on `feature/mvp-skeleton`.

| Step | Work | Done when | Estimate |
|---|---|---|---|
| **0. Setup** ✅ 2026-12-09 | Branch created. Plan written. x28 sample copied to `vendor-data/x28/x28_test_sample_merged.json` (git-ignored). Old dev server stopped. `npm ci` run. Lint, typecheck, 6/6 tests and build pass. Still to do: the user adds `OPENROUTER_API_KEY` to `.env.local` before step 6. | Lint, typecheck, tests and build all pass | 0.5 d |
| **1. Specification** ✅ 2026-12-09 | `docs/metrics.md` (exact definitions of the ten metrics) and `docs/data-model.md` (tables, fields, origin, precedence). The user accepted every proposed refinement; they are listed at the end of each document. | Reviewed by the user | 1 d |
| **2. Schema and migrations** ✅ 2026-12-09 | Migration runner for every `db/NNN_*.sql`; `002_reference.sql`, `003_pipeline.sql`; types in `lib/domain` (`vocabulary.ts`, `model.ts`, `ids.ts`). `tests/schema.test.ts` builds the database from scratch twice, re-applies all migrations over existing data, checks that the TypeScript value lists match the SQL CHECK constraints, and tests the views and uniqueness rules. Lint, typecheck, 15/15 tests and build pass. | The database builds from scratch twice in a row; tests pass | 1–1.5 d |
| **3. Reference data** ✅ 2026-12-09 | ESCO client and sync (`lib/taxonomy/esco-*.ts`): paging, gap filling through the search index, the `/resource/concept` fallback. Loaded: 2,942 occupations, 619 ISCO groups, 13,499 skills, 113,739 occupation-skill links, about 227k ESCO aliases; DE, FR, IT and EN labels for 100%; 0 failures, 10 partial records. Own catalogues in `config/*.csv` (`lib/taxonomy/catalogues.ts`): 15 categories, 69 skills, 284 tools, 56 implications, 69 links to ESCO, 17 role families with 49 members (accepted by the user; Full-Stack, Mobile and Cloud/DevOps *refine* neighbouring families, data-model §2), languages, CEFR, education, cantons, NOGA, x28 industries, agencies. `normalize()`, alias lookup (our aliases win over ESCO's), view `radar_occupation_families`. `npm run taxonomy -- sync esco | sync catalogues | status`; `/quality` (staff only) shows the reference data and runs the sync. Lint, typecheck, 23/23 tests and build pass. | ESCO is loaded (about 3.5k occupations and about 14k skills, 4 languages); sync report written; unit tests for normalize and implications pass | 2–3 d |
| **4. x28 ingestion and cleaning** ✅ 2026-12-09 | Adapter (`lib/pipeline/x28/adapter.ts`), PII stripping (`pii.ts`), rules (`rules/`: agency, locations, duplicates, flags, entry-level keywords in `config/entry-level.csv`), raw layer, x28 layer of the star, new table `radar_job_tags` (tags as received, re-projected after mapping), resolve step (`resolve.ts`, x28 values and rules for now), run report; `npm run pipeline -- ingest x28 <file> [--as-of]` and `status`; `/quality` panel "x28 test sample", `/quality` linked in the navigation. Sample, as of 2026-12-01: 357 loaded, 0 unusable, 186 companies, 348 in the universe; excluded 9 duplicates (8 groups), 0 deleted, 0 non-IT (JOB tags are mapped in step 5, so all 357 are IT by the default rule); flags stale 164, multi_region 13, no_location 90, language_unknown 6; 215 via agencies (214 x28 flag, 1 phrase); 203 entry level; personal data removed from 154 texts (e-mail) and 74 (phone). A second run adds nothing (0 new jobs, 0 new raw payloads). Lint, typecheck, 29/29 tests and build pass. | 357 postings loaded; report shows how many were loaded or excluded and why; re-running creates no duplicates | 1.5 d |
| **5. Tag mapping** ✅ 2026-12-09 | Soft-skill catalogue `config/soft-skills.csv` (32 entries, 22 linked to ESCO transversal skills; other transversal skills now count as hard). Mapping run (`lib/pipeline/mapping.ts`): reviewed rows from `config/x28-tag-map.csv` → exact and alias match → local candidates (`lib/taxonomy/candidates.ts`) plus OpenRouter in two passes (`lib/ai/openrouter.ts`, `map-tags.ts`; default model `anthropic/claude-haiku-5.5`, only tag labels and short phrases sent) → re-projection of all jobs. `npm run pipeline -- map x28 [--no-ai] [--refresh] [--model M] \| coverage \| review x28 <file>`; `/quality` panel "x28 tag mapping"; `unmapped_tag` issues for tags in 3+ jobs. AI run: 2,045 tags, 189 calls, USD 0.39. Review by Claude on the user's behalf: all 147 JOB tags, SKILL and JOB_EXPERIENCE tags in 5+ jobs and low-confidence ones in 3+ jobs, 340 rows (72 changed by hand, 69 "no concept"). Coverage of occurrences: JOB 93% (469/507), SKILL 80% (3,675/4,603), JOB_EXPERIENCE 80% (1,071/1,332). Jobs with an x28 occupation 343/357; non-IT 35 (mechanics, PLC programmers, installers and electricians); universe 313. A job is non-IT only when none of its JOB tags is IT (data-model §4, §8 items 13–17). Lint, typecheck, 34/34 tests and build pass. | Coverage report exists; frequent JOB and SKILL tags reviewed | 1.5–2 d |
| **6. AI enrichment** ✅ 2026-12-09 | Prompt and schema `enrich-1` (`lib/ai/enrich-job.ts`; title and text only, no x28 values; quotes instead of confidences), code checks (`lib/ai/verify.ts`: quotes found in the posting, known ids, IT status and family consistent, years ≤ 25), run (`lib/pipeline/enrich.ts`): one answer per distinct text and model, cached in `radar_enrichments`, one retry with the problems listed, a stop on account errors or 10 failures in a row; applying writes AI values, AI skill and language rows (tool names matched in code; unmatched ones in `radar_unknown_terms`), inferred skills and the resolution in one transaction; `invalid_ai` issues per job. `npm run pipeline -- enrich x28 [--model M] [--limit N] [--force] [--no-apply]` and `models`; `/quality` panel "AI enrichment" (applied model, cost, field statuses, model comparison, unmatched tools). Haiku 5.5 run, finished on a new key with paid credits: all 354 texts answered (350 passed every check, 4 lost a value), USD 0.48, about 6.7k input and 1.4k output tokens per request. Comparison on the same texts (`--no-apply`): `deepseek/deepseek-v4.1-flash` answered 332 (22 failed the checks twice; USD 0.53 for the stored answers, about USD 1 with the failed attempts), `openai/gpt-6-luna` answered all 354 (USD 0.21). Agreement between the models: IT status 97–99%, role family 91–95%, entry level 75–85%, tools 75–80%. Agreement of Haiku with x28: IT status 90% (of 339), role family 71% (of 340), entry level 91% (of 106), language 99% (of 351). Open after applying: 35 IT and 40 role-family conflicts, which x28 still wins provisionally (data-model §4), and 4 answers that lost a value. Failed runs used to exit with code 0 because PGlite writes `process.exitCode`; the CLI scripts now set it after closing the database. Code review: 10 findings fixed (quotes match whole words only; a failed write stops every worker; a forced re-ask replaces the answer in one transaction; applying a model without answers is refused; CLI numbers are checked; `--limit 0` applies without a key). Lint, typecheck, 37/37 tests and build pass. | Every posting enriched; check failures logged; cost logged | 2 d |
| **7. Spot-check and evaluation** ✅ 2026-12-09 | `/review` (`app/review/`, `lib/pipeline/review.ts`): 20 stratified postings from the applied model's answers (data-model §8 item 24), the text with AI quotes and x28 phrases highlighted, a form per posting: the correct value of six value fields, and list items (skills, soft skills, languages) marked wrong; verdicts per subject in `radar_spot_checks`, editors only. `npm run evaluate` (`scripts/evaluate.ts`, `lib/pipeline/evaluate.ts`): accuracy per value field, precision and recall per list, for x28 and the AI, and every stored model scored on the same truth; `/quality` panel "Spot check" shows the same live. On the sample: 209 of 211 AI quotes are highlighted (two span words x28's text glues together); 294 list items and 120 values to check. Code review: 8 findings fixed (whole-word highlights; one reviewer per posting in the scores; a save is refused when the posting's AI or x28 values changed since it was opened; skills of kind language left out of the skills list; every value required on the server; checked postings stay in the sample). Lint, typecheck, 39/39 tests and build pass. The user delegated the check to Claude: verdicts are stored as reviewer `claude`, and the judgment calls are data-model §8 items 25–29. Result on the 20 postings, AI / x28: IT status 95% / 85%, role family 95% / 65%, entry level 85% / 50%; experience 85%, education 85% and remote 95% (AI only). Lists, precision / recall: skills AI 100% / 23% (the AI names tools only, x28 also ESCO skills), x28 84% / 88%; soft skills AI 95% / 74%, x28 89% / 84%; languages AI 88% / 100%, x28 75% / 100%. Scored on the same truth, DeepSeek and Luna match Haiku on IT status and role family and do better on entry level (90% and 100%). Caveats: 20 postings with conflicts oversampled, and a Claude model's answers judged by Claude. | Accuracy per field for AI and x28 shown on `/quality` | 1 d plus the user's time |
| **8. Metrics** ✅ 2026-12-09 | `lib/metrics`: `filter.ts` (URL parameters → `Filter`, values checked against the reference tables, unknown ones dropped and reported; `Filter` → SQL over `radar_universe` with the own-dimension rule), `index.ts` (M1–M10 with the result contract of metrics §1.4), `constants.ts`. `tests/metrics.test.ts`: month arithmetic, ranking, the z-test, combination keys, and all ten metrics on a 7-job fixture plus 80 jobs for M9, with answers worked out by hand. On the sample (311 jobs in the universe): 54% entry level; ZH 56 and BE 50 jobs; IT Support 68 and Software Developer 61; German not required in 5% of the 244 jobs that state a language; 62% through agencies; 51 new jobs in November 2026 (+26 on October); M9 reports "not enough postings" with 3-month periods (24 jobs in June–August 2026) and finds one significant change with 6-month periods. Refinements found while building: metrics §5 items 11–16. Lint, typecheck, 41/41 tests and build pass. | All ten metrics are correct on fixtures and plausible on the sample | 1 d |
| **9. Dashboard** ✅ 2026-12-09 | `/explorer` (`app/explorer/`, staff only while the x28 display licence is open, linked as "Market explorer"): a filter bar with the created-month range, the toggles entry-level only, without agencies and without stale postings, and removable chips; a row of key figures (M1, plus "German not required" from M6 and the agency share from M7); panels for M2–M10, each with a footer giving source, as-of date, base and notes. Every bar, canton tile, month and list row is a link that sets or removes a filter, so every panel recomputes and the whole view lives in the URL; M3 and M4 drill down with a way back, M7 and M9 have their own switches (`employers=all`, `trend=6`). `lib/metrics/explorer.ts` builds the links and the chip labels; styles are scoped in `explorer.module.css`, so Human's `app/style.css` is unchanged. Decided by Claude on the user's behalf: the canton map is a tile grid (one square per canton, roughly in place) instead of swisstopo boundaries, so no boundary data or licence is needed for the MVP. Checked in headless Chrome on the sample: canton, family, skill, toggle, chip, month, switch, period form and "Clear all" clicks, at 1440 and 420 px wide. Lint, typecheck, 42/42 tests and build pass. | Clicking through the views works on the x28 sample | 2 d |
| **10. Quality page, docs, demo** ✅ 2026-12-09 | `/quality` gains the last panel of §9, "Open issues": open issues by kind and field (unmapped tags in one row) with the latest examples and their x28, AI and resolved values; on the sample 98 open issues: 40 role-family and 35 IT conflicts, 10 entry-level inconsistencies, 7 entry-level conflicts, 4 invalid AI answers, 2 language conflicts, 50 unmapped tags. README section "x28 MVP skeleton" (setup, the commands in pipeline order, the pages). `docs/demo.md`: a 15-minute script, structure → load → clean → AI check → metrics → dashboard. Rehearsed by Claude: re-ingest gives 0 new jobs and 0 new raw payloads and leaves all ten metrics unchanged; `coverage`, `models` and `evaluate` run; the dashboard walk-through was clicked in headless Chrome. Lint, typecheck, 42/42 tests and build pass. | Demo rehearsed end to end | 1 d |

Total: about 15–18 working days at an intensive pace. Steps 6–7 can overlap with 8–9: the dashboard works with x28 values first and switches to `resolved` values when they are ready.

## 11. Working rules

- **Branch:** `feature/mvp-skeleton`, local only. **No `git push` without the user's explicit permission.** A pull request goes to Human (repo owner, hmnhoomandev) later.
- **Secrets:** `OPENROUTER_API_KEY` lives only in `.env.local` (Git ignores it). The key is never pasted into chat or committed.
- **x28 data:**
  - It stays in `vendor-data/` (ignored) and is never committed or published.
  - The first uploaded 200-job JSON contains an x28 session token. Do not copy that file; use the merged 357-posting file.
  - Source of the merged sample: `C:\Users\Volodymyr\.claude\uploads\b4069015-f7ea-448e-bbac-c7c3e7044ffe\7b152c69-x28_test_sample_merged.json`.
- **Tests and checks:** tests use synthetic fixtures only. Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` before every commit.
- **Next.js:** this is Next.js 16.5.1. Read `node_modules/next/dist/docs/` before writing Next-specific code (see `AGENTS.md`).
- **Dev server:** stop any running dev server before `npm ci`; Windows gives EPERM otherwise.

## 12. Open items (not blocking the skeleton)

Questions for x28:
- Can they provide `seniority` for all postings?
- Can they provide history for past periods?
- What does the licence allow for AI processing and for displaying data (internal or public, aggregates or individual postings)?
- Can they provide the fields `duplicategroup`, `homeoffice`, `temporary`, `educations` and `qualityscore`?
- Can we get access to `/updates`?
- Do they have a mapping of their tags to ESCO or ISCO?

Other open items:
- The canton map is a tile grid (step 9). Real boundaries (swisstopo, simplified) need their licence checked first.
- `npm audit` reports 8 findings (2 high, 6 moderate). All come through `exceljs`, via `unzipper`, `uuid`, `glob` and `rimraf`. The automatic fix would downgrade `exceljs` to 1.7.0, which is a breaking change. Decide this separately with Human; it does not block the MVP.
- `AGENTS.md` and `CLAUDE.md` are untracked. `next dev` generates them; `AGENTS.md` itself says committing them keeps the tree clean. Decide with Human whether to commit them.
- After the MVP: Studio corrections for x28 records, digests, further sources, history marts and trends.
