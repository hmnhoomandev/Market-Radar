# Market Radar: the data pipeline for many sources

On 2026-12-11 the user received a second x28 file (1,000 postings, a year of them) and asked how Market Radar should take in data from several sources (x28 in two formats, a CSV from someone, TechMap, KOF, later perhaps postings collected from company career pages), keep one clean database, and build every page from it. This plan says how. Decisions marked *user* are theirs; *Claude, agreed* are proposals the user accepted; *Claude* marks choices made on their behalf that the user has not yet reviewed.

## 1. What the user asked for

- A **flow**: any source and format → one format we work in → check whether the job is already known → keep only IT → read the text with AI → a clean, structured database → pages.
- **A job we already have is not stored again.** It is dropped; nothing is cleaned or sent to AI twice.
- **Levels in three groups** (junior, middle, senior), with the finer label kept: intern, trainee and assistant count as junior.
- **Text and parameters are kept apart** in the database. Where a source gives no fields, the parameters come from the text through AI.
- A page **"Data sources & quality"** that shows, per source, how many jobs came in, how many are new, from which period; not market analysis, only the state of the data. Connectors for JSON, CSV and other formats, so that a file someone sends can be added.
- **Not-IT postings are dropped early**, also when a source such as TechMap returns them by API.
- **One AI model**, the best one, because three models in the last run cost most of the credits.

## 2. What exists today (Claude's reading of the code)

| Stage | Today | Limit |
|---|---|---|
| Raw layer | `radar_raw_records`: every payload with its hash. | Fine for any source. |
| Adapter | `lib/sources/x28/adapter.ts`, one function for x28. | Reads only the older x28 field names (`plaincontent`, `geolocations`, `workquota`, `metadata`) and a JSON array. The new archive uses `content`, `locations`, `workQuota`, `metaData` and one posting per line: all 1,000 postings pass without an error and lose their text, cantons, workload and tags. |
| Load | `ingestX28` in `lib/pipeline/load.ts`: PII, companies, jobs, locations, tags, duplicates inside the source. | Every stage assumes source `x28`. |
| Known-job check | Same source and id: updated. Same title, company and day: duplicate, but only inside the source. | A job that arrives from a second source is stored again and counted twice. |
| IT or not | A tag map from x28 tags to ESCO occupations, then the AI. The rule "if nothing says otherwise, IT" exists because x28 sent only IT. | Wrong for a source with all jobs. Every text goes to the AI, IT or not. |
| Levels | `is_entry_level`: true / false / unknown. x28 `JUNIOR` counts, other x28 values (`INTERN`, `TRAINEE`, `ASSISTANT`) do not exist for it. | No middle, no senior, no finer label. |
| Lifecycle | `deleted` boolean. The metrics leave deleted jobs out. | The new archive gives a closing date for 934 of 1,000 jobs. As `deleted` they would empty the pages; ignored, they would look open. |
| AI | `enrich` reads every x28 text once per model and prompt version; answers are cached by text. Three models were compared on the whole sample. | Limited to x28. |
| Quality page | Reference data, tag map, runs, one x28 panel, AI, issues, spot check. | Nothing per source, nothing about what each load brought. |

## 3. The design

```
 connector ─▶ raw ─▶ canonical job ─▶ intake gate ─▶ clean ─▶ AI reads ─▶ resolve ─▶ star ─▶ pages
 (file/API)   (kept   (one neutral     known?         PII,     the text,   source /   (jobs, (every page
               as is)  shape)          not IT?        text     one model   AI /       skills, reads only
                                       same job from            only for    manual     ...)   this)
                                       another source?          new jobs
```

1. **Connector** (`lib/sources/`): reads a file or an API and says nothing about meaning. It gives raw items (`source`, `external id`, payload). It also owns its quirks: field spellings, timestamp formats, one JSON array or one object per line, an API's quota.
2. **Raw layer:** as today; the payload is kept once per hash.
3. **Canonical job** (`lib/sources/canonical.ts`): one neutral type every adapter produces: source, id, url, title, text, created, updated, closed, company (name, uid, size, agency flag), places (canton, postal code, city), workload, the source's own level word, language, and the source's own tags. An adapter returns the job or the reasons it cannot.
4. **Intake gate** (`lib/pipeline/intake.ts`), cheapest check first, with an outcome and a reason for every record:

   | Check | Outcome |
   |---|---|
   | No title, no company, no valid date | `invalid`: in the run's report, with the reason |
   | This source and id are already stored | `seen`: `last_seen` moves; the data is replaced only if the new payload is newer |
   | Title says it is not IT (rules, section 6) | `not_it`: kept as a short record with its reason, never stored as a job |
   | The same job came from another source (section 4) | `linked`: a short record pointing at the job we have; nothing else is stored |
   | Otherwise | `new`: cleaned, stored, read by the AI |

5. **Clean:** only for new jobs: HTML to text, PII removal (as today).
6. **AI** (`lib/pipeline/enrich.ts`): reads the text of every new job, once, with one model. It is the same yardstick for all sources: the skills of an x28 job and of a TechMap job come from the same reading, so a rising share of a skill is never an effect of adding a source.
7. **Resolve:** as today (the source's own value, the AI's value, a manual value, one rule per field, the origin recorded), with the names made neutral.
8. **Star and pages:** unchanged. Every metric still starts from `radar_universe`.

Re-runs: raw records are the truth. After a change of rules, the gate can be run again over the stored raw records of a source (for rejected jobs: "check them again").

## 4. Is this job already known?

The ladder, strict to loose. The first rule that applies decides.

1. **Same source and id:** the same job (an update).
2. **Same address:** the link to the original posting, with query and fragment removed, the host in lower case without `www.`, a trailing slash ignored.
3. **Same company, title and place:** the company by CHE number (`uid`), otherwise by name made equal across spelling (case, accents, `AG`, `GmbH`, `SA`, `Sàrl` and similar dropped); the title through `normalize()`; at least one canton in common (or none known on either side); created within 14 days of each other.
4. **Same company and title, but the dates or places do not fit:** the cleaned texts are compared (the share of shared 5-word sequences). 85 % or more: the same job. Less: new.
5. **Unsure** (a company and a text look alike, the title differs a little): not decided by code. The record is stored as new and listed on the sources page as "to check", with its likely twin.

A posting that is **published again** by the same company with the same title more than 60 days after the first one is a **new** job: a place that is hard to fill is a fact about the market.

The job we already have stays the job; the other source's record becomes a short row (source, id, address, title, company name, dates, which job it matches, why). It costs nothing and gives three things: the next load of that source recognises it at rule 1; a job that a source keeps sending is known to be still open; and the sources page can say "TechMap sent 1,000, of which 300 we already had".

## 5. Levels

Two columns on the job: `seniority` (the finer label) and `seniority_group`.

| Finer label | Group |
|---|---|
| `intern`, `apprentice`, `trainee`, `assistant`, `junior` | **junior** |
| `mid` | **middle** |
| `senior`, `lead` | **senior** |
| not stated | none: shown as **unknown** |

- **Unknown stays unknown.** Most postings say nothing about it, and filing them under middle would distort the market.
- `is_entry_level` stays, now derived: true for the junior group, false for middle and senior, null for unknown. Every page and filter keeps working, and "open to beginners" now includes interns, trainees and assistants.
- Sources: x28 `JUNIOR`, `INTERN`, `TRAINEE`, `ASSISTANT` give the finer label; other sources give theirs through a small word list (TechMap `careerLevel`). The AI reads the text and answers with the finer label and a quote; the rules in `config/entry-level.csv` and "three or more years asked means not junior" stay.
- "Assistant" can be a job title (Projektassistent) rather than a level. The finer label keeps that decision open to change.

## 6. Dropping what is not IT

1. **When asking an API** (TechMap): ask only for Switzerland and for IT words in the title, to save the quota. This filter is rough in both directions and decides nothing.
2. **Title rules** (`config/it-titles.csv`, whole words, four languages): a title with an IT term and no non-IT term passes; a title with a non-IT term (nurse, driver, cook, salesperson) and no IT term is `not_it`; anything else is unsure.
3. **Unsure and passing titles go to the AI**, whose answer "IT or not", with a quote, decides. A job the AI calls not IT stays in the database with `is_it = false` (the answer is already paid for and cached); it never enters a metric.

Rejected records are not deleted. The sources page lists a sample of them with the reason, so that once a month 20 can be read and a rule that throws out real IT jobs is found. The rule "no signal means IT" is kept only for sources declared as IT-only (the x28 clusters).

**Decided titles** (2026-12-14, decided by the user): a title matching an `always_it` term of `config/it-titles.csv` is an IT job even when the AI says otherwise; only a value set by hand overrides it. The first such term is Mediamatiker (EFZ), counted as ICT vocational training. One more recruiter was added to `config/agencies.csv` the same day. After changing either list, `npm run taxonomy -- sync catalogues` (agencies) and `npm run pipeline -- reapply` bring the stored jobs up to date without a new load or AI call (*Claude*).

## 7. Lifecycle

Each job has `first_seen`, `last_seen` (the dates of loads) and now `closed_at`. A source's closing date goes there; a boolean `deleted: true` from a source keeps meaning "removed, not counted". A closed job is **counted** in the market view for the period it was published in: demand is what employers asked for, not what happens to be open today. An "open now" filter can follow (not in this plan). Metrics that mean "now" (the Overview's current counts) need a decision when that filter comes; until then the pages show what they show today.

## 8. Text and parameters

Unchanged and already right: `radar_raw_records` holds the original; `radar_jobs.text_clean` holds the cleaned text (private); parameters live in columns of `radar_jobs`, in `radar_job_skills`, `radar_job_languages`, `radar_job_locations`. Every parameter keeps its origin (source, AI, manual, rule). What changes: the names `x28_value` and origin `x28` become `source_value` and `source`, so that the same columns serve every source. The tag map stays per source (`radar_source_tag_map.source`).

## 9. One AI model

Haiku 5.5 reads every new text. Last time (357 texts): Haiku answered all and 350 passed every check ($0.48); GPT-6 Luna answered all ($0.21); DeepSeek answered 332 and cost about $1 with its failed attempts. About 1,000 new texts cost about $1.35 with Haiku. Another model is tried only on a sample of 20 to 50 texts, and only when the prompt changes or the volume makes the price matter; Luna is then the candidate. `OPENROUTER_MODEL` stays the one place that names the model. Before a run, the page and the command say how many texts will be read and what it will cost, and ask.

## 10. Where the data comes from

| Connector | Kind | Notes |
|---|---|---|
| x28 JSON (array), x28 JSON Lines | file | One connector, both shapes, both field spellings |
| CSV | file | Columns are matched to our fields on first load and saved per provider (`radar_source_profiles`), so that the next file of the same provider loads without questions |
| Excel (.xlsx) | file | After CSV; needs a small library, to be decided |
| TechMap | API | RapidAPI key, `countryCode=ch`, always a date; the connector counts requests in the database and stops at 100 a month (the free plan; above it RapidAPI bills; 10 postings a request). The answers are schema.org `JobPosting` objects. The data may be stored for analytics, not resold (their FAQ); the contract is the RapidAPI terms, which are to be read before anything is stored. History: 3 months |
| KOF | to be decided | The format is not known yet |
| schema.org `JobPosting` (company career pages) | page | One connector for many sites; later |

**Collecting ourselves:** large portals forbid automatic collection in their terms. Official APIs and feeds, schema.org markup on companies' own pages and partner files are safe; portals are not, without their permission.

## 11. The page "Data sources & quality"

`/quality` keeps its name in the sidebar's URL and becomes "Data sources & quality", staff only for the real data. A mockup comes before the code.

- **Sources:** one card per source: kind, last load, jobs total, new in the last load, already known, not IT, to check, period covered (earliest to latest created date), how complete the fields are (canton, text, company, level, workload).
- **Last loads:** every load as one line with its funnel: arrived → valid → already known → not IT → linked to another source → new → read by AI.
- **Overlap:** how many jobs are in two or more sources.
- **To check:** the unsure matches with their twins; a sample of the rejected as not IT.
- **Add data** (editors): choose a connector, drop a file (CSV, JSON, JSON Lines) or connect an API, match columns (CSV), see a preview report (what would be new, known, not IT, how much the AI would cost), confirm. Nothing is written before the confirmation.
- Below: what the page has today (reference data, tag map, AI, issues, spot check), now per source.

## 12. Steps

Each step ends with lint, typecheck, the tests and a local commit; every test uses synthetic postings of the same shape. Nothing is pushed or sent to a pull request without the user's permission. Real data stays in `vendor-data/` (Git ignores it); no real titles, ids or company names in docs or commits.

| Step | What | Status |
|---|---|---|
| 1 | This plan and a mockup of the sources page (https://claude.ai/artifact/Vw8GWFLvojkKTVqy7HWDzE, private, example numbers). | ✅ |
| 2 | **Read the archive.** A reader for a JSON array, JSON Lines and an object with `jobs`; the x28 adapter takes both field spellings and the new timestamp shape; a closing date goes to `closed_at`; the source's level word is kept. Tests with synthetic postings in both shapes. A preview of the archive on a copy of the database (counts only).<br>*Claude, first reading:* all 1,000 records read with no error: text for 972 (the rest have none), a canton for 997, workload for 1,000, tags for 1,000, a closing date for 934, a level word for 1,000 (818 JUNIOR, 144 INTERN, 22 ASSISTANT, 16 TRAINEE). Loaded into a copy of the real database (the real one untouched): 967 new jobs and 11 whose id the first sample already had; 1,324 jobs in all, 1,216 in the universe, 82 not IT by the tag map, 26 duplicates inside the source. The AI has not run on them. The loading code still sets `deleted` only from a boolean, and `closedAt` is not stored until step 3. | ✅ |
| 3 | **Levels and lifecycle in the model.** Migration 006: `closed_at`, `seniority`, `seniority_group`; vocabulary and schema test; resolve derives `is_entry_level`; the AI prompt `enrich-2` returns the finer label.<br>*Claude, first reading:* the label follows the resolved entry level (an entry level is always in the junior group, a not-entry level never is), a manual value is never changed. `closed_at` is stored on insert and update. Consequence: the prompt version changed, so the cache of AI answers no longer matches and every existing text has to be asked again before it has a label; nothing was run. | ✅ |
| 4 | **Neutral names:** `x28_value`→`source_value`, origin `x28`→`source`; the AI step and the status read every source. | ✅ Migration 007 renames the column and the stored values (also `x28_only`, `x28_flag` and the spot-check subject) and re-creates the CHECK constraints.<br>*Claude, first reading:* tried on a copy of the real data (all counts kept, a second start changes nothing). The AI step (`pipeline enrich`, no source argument), the status summary, the spot check and the model comparison now cover jobs of every source; runs are recorded with the source `all`. `radar_aliases.origin` keeps `x28` on purpose (the catalogue of an alias, not the source of a job). The pages for x28 (tag mapping, x28 panel) still say x28; step 7 replaces them. |
| 5 | **The intake gate:** the table of short records (`radar_job_links`), the ladder of section 4, the title rules of section 6, the preview report, the command `ingest <source> <file> [--preview]`. | ✅ Migration 008, `lib/pipeline/intake.ts`, `lib/pipeline/rules/it-titles.ts`, `config/it-titles.csv`, `ingest x28 <file> --preview`.<br>*Claude, first reading:* the gate sits in front of the x28 load for now; a second connector (steps 8 and 9) only has to hand over the same neutral shape (`GateJob`). Decisions made on the way: the address rule is skipped when the address cannot name one posting (a bare host, or a query-only page); texts under 20 five-word sequences are never compared; the title rules apply to every source, x28 included, because a clear non-IT title would otherwise cost an AI reading; a record that was linked or rejected once is known by its short record and is not judged again (judging again after a rule change is not built yet). On the archive (counts only, nothing written): 712 of 1,000 titles pass as IT, 284 are unsure and go on, 4 are rejected; by their titles all 4 look like non-IT postings (3 of them x28's own tags had counted as IT), so the rules seem to lose no real IT job there, but they also catch only 1 of the 22 that the tag map and AI already call non-IT: the AI decides the rest. |
| 6 | **One model, only for new:** the AI reads jobs without an answer for any source; cost estimate before a run; docs. | ✅ `estimateEnrichment` (texts, answered, to read, price per text, estimate), `keyStatus` (the key's limit and what is left, numbers only), and `pipeline enrich` that prints the estimate and the key's remaining limit first, stops when the estimate is more than what is left, and asks for `--yes` above 25 texts; `--estimate` stops after the numbers.<br>*Claude, first reading:* "only for new" was already true (answers are cached by text, prompt version and model) and "every source" came with step 4, so this step adds the look before the run. The price per text is the average of what the model's valid answers cost so far (about USD 0.0014 for Haiku 5.5), or an assumed USD 0.0015 for a model never asked. On the copy of the real data with the archive loaded: 1,267 texts to read, about USD 1.72, because the prompt `enrich-2` made every earlier answer stale. The browser's own estimate comes with the sources page (step 7). Nothing was asked of the model. |
| 7 | **The sources page** from the approved mockup. | ✅ `/quality` is now "Data sources & quality" (sidebar: "Sources & quality"): four tiles, a row per source, the funnel of the last load, the list of loads, "To check" and "Left out as not IT"; the former quality summary and folds follow under "Quality". Data: `lib/pipeline/sources.ts`.<br>*Claude, first reading:* looked at with invented postings of two sources on a scratch copy, at 1366 and 390 px (no overflow, no page errors); the real data was not shown on screen. Left out of this step on purpose: the "Add data" dialog (step 8), "mark as IT" on a rejected record and a button to decide a "to check" pair (the column `resolution` exists, nothing writes it yet), and one row per file shape (x28 JSON and JSON Lines are one source `x28`, told apart by the file name in the loads list). The old x28 panels in the folds still say x28. |
| 8 | **Add data from the browser** (editors): upload, preview, confirm; the CSV connector with saved column matching. | ✅ CSV connector (`lib/sources/csv/`, `lib/sources/canonical.ts`): comma, semicolon or tab; columns matched by name in four languages, the matching saved per source (`radar_source_profiles`) and reused for the provider's next file; dd.mm.yyyy dates, workload ranges, places via `config/places.csv`, level words. A generic loader (`lib/pipeline/load-generic.ts`) takes any canonical job through the same gate, raw layer and AI queue as x28. CLI: `npm run pipeline -- ingest csv <file> --source <name> [--it-only] [--map field=Column] [--preview]`. Browser: on `/quality`, editors get **Add data**: source, file, then a check page with the column matching (editable), the funnel, a sample of what the gate turns away, and the AI cost note; nothing is stored in the job tables until **Load into the database**. The file waits in `radar_uploads` (migration 010), up to 20 MB.<br>*Claude, first reading:* the flow was run in the browser on a scratch copy with an invented four-row file (upload → check → load, no page errors); 113 tests pass. Decisions made on the user's behalf: a source that is not marked IT-only counts as not IT until the AI has read it; the browser upload takes CSV only (x28 JSON stays on the command line, because those files can carry a session token); a CSV file in a Western European encoding is read as windows-1252 when it is not UTF-8. |
| 9 | **TechMap connector** with the quota counter (tested with a fake API). KOF when its format is known. | ✅ TechMap; KOF waits for its format. `lib/sources/techmap/` (reader and client), migration 011 (`radar_api_usage`). Two commands: `fetch techmap --since YYYY-MM-DD [--pages N] [--quota N] [--title T]` asks the API and saves the answers to `vendor-data/techmap/`; `ingest techmap <file> [--preview]` loads such a file through the same gate as every source and spends no quota; `quota techmap` shows the month's count. The key is `RAPIDAPI_KEY` in `.env.local`.<br>*Claude, first reading:* tested only against a fake API (115 tests in all; no real request was sent and no key was used). **The shape of TechMap's answers is not verified:** it comes from the provider's public helper (schema.org `JobPosting`, up to 10 to a page, under `data`), which names only some fields, so the reader takes each field defensively and lists what it cannot read; the first real answer may need a small fix in `lib/sources/techmap/adapter.ts`. **The RapidAPI terms on storing data could not be read** (the page gave my tool nothing readable, and the summaries I found say only that each API provider's own terms apply), so nothing real should be stored before the user has read the terms of this API on its RapidAPI page; the earlier note (storable for analytics, not resold) comes from TechMap's FAQ. Decisions made on the user's behalf: asking and loading are two commands, so that a preview or a repeated load never spends quota; a request is counted before it is sent and a failed one counts too; the pages received before an error are saved, not thrown away; the month is the UTC calendar month, which may differ from the billing month of the plan; a source not marked IT-only counts as not IT until the AI has read it, as for CSV; the browser's "Add data" takes files only, an API is connected from the command line. |
| 10 | **Docs,** and loading the archive into the real database, with the user's go-ahead (it costs about $1.35 of AI). | ✅ Done on the user's go-ahead, on 2026-12-12. A copy of the database was made first (`.market-radar/postgres-before-step10`, outside Git). The archive (1,000 postings) was loaded: 963 new, 11 already known, 4 turned away by title, 22 repeated inside the file. Then `pipeline enrich` read 1,263 texts with Haiku 5.5 and prompt `enrich-2`.<br>*Claude, first reading:* it cost USD 2.00 against the estimate of 1.72, because 68 requests had to be repeated; 1,249 answers passed every check, 13 passed with errors (kept, listed as issues), 1 text got no usable answer and is asked again by the next `enrich`. The key's limit is USD 10. After the run the real database holds 1,320 jobs of source x28, 1,145 of them IT, 1,120 in the universe (the AI took 93 more out as not IT). Levels in the universe: 949 junior group (830 junior, 101 intern, 7 trainee, 6 assistant, 5 apprentice), 84 middle, 8 senior, 79 without a label; entry level yes 949, no 104, unknown 67. The entry-level count is lower than the source's own level word alone gave (1,155 before the AI, over all 1,320 postings, not only the universe), so the reading changed it; this is not yet checked by hand. Both numbers belong to one sample of the market, not to the market. |

## 13. Limits and risks

- The embedded database serves one process: a command-line load needs the web server stopped. A load started from the browser runs inside the server, which owns the database, so it works.
- A year of postings does not make a trend of a year of the market: 1,000 per source is a sample. The pages already say so.
- TechMap's free plan holds 3 months and 1,000 jobs a month, and every request over the quota costs money; the connector enforces the quota.
- KOF's format and terms are unknown.
- The rejected and linked records hold titles and company names of public postings; they stay in the real database and never in Git or in docs.
