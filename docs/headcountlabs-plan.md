# Headcount Labs as a third source

Plan of 2026-12-15. The user agreed the decisions of §1 and asked for the plan to be carried out without waiting; what
*Claude* decided on the way is marked. Nothing here is pushed.
Mockup (private until shared, not approved before building): https://claude.ai/artifact/9QWjUWy3RJGjDuwaqVSHEh.

## 1. Agreed with the user

- Headcount Labs stands next to TechMap and x28: Swiss IT postings of **all levels**, each marked with its level.
- Resellers of remote jobs and suspicious employers are **marked and left out of the statistics, never deleted**.
- The market pages get a **level filter** and a **source filter**.
- The service's answer is kept whole; open or closed is kept; the place to fetch the next changes from is kept.
- A posting without a publication date (about 10 %) takes the first-seen date and is marked so.
- Order: connector → a trial portion of about 300 (about USD 0.5) that the user checks → the rest only if it is good.

## 2. What the service is like

Docs and OpenAPI read on 2026-12-15; a saved answer of 250 postings. No live call was made while building (the key is in
`.env.local`, which *Claude* does not read).

| Fact | Effect on the design |
| --- | --- |
| `GET /v1/jobs`: `country`, `title_advanced` (≤ 400 characters), `updated_since`, `currentness`, cursor, 250 a page | Download by groups of title words; one job can come in several groups. |
| `GET /v1/jobs/changes` filters by company only: no country, no title | **Not used** (*Claude*): it is the whole world's changes and every event costs a record. Changes are fetched with `updated_since` and all three `currentness` values, which costs only Swiss IT records. |
| A cursor can answer 400 after a new snapshot (the docs disagree) | A 400 on a cursor restarts that group. |
| Free: 100,000 records a UTC month, 1,000 requests a day, 1 a second | Records and requests are counted before they are sent; the request over a limit is never sent. |
| Answers carry `X-Data-Records-*`, `X-Data-Requests-*`, `Retry-After` | The service's own numbers raise our counters; a short wait is waited out. |
| Values wrapped as `{state, value}`; the docs contradict themselves in places | Everything is read defensively; what cannot be read is listed. |
| Regions are written many ways ("Canton de Vaud", "Genè", "Zürich (de)", "AG") | Region, then city; cleaned; `config/places.csv` extended; unknown places reported. |

Of the sample, our title gate keeps all 250 (220 surely IT, 30 undecided, which the AI settles).

## 3. Design

### 3.1 Two stages: download everything (free), load in portions (*Claude*)

All Swiss IT postings are about 2,000 records, 2 % of a month's free records. AI reading is what costs money. So:

1. **Download** puts every posting whole into a holding table (`radar_source_inbox`), one row per `job_id`.
2. **Load** takes a portion of the chosen size from it, through the same pipeline as TechMap (raw record → gate → star
   schema → rules), then the AI reads the new texts.

The portion is picked in a fixed pseudo-random order (a hash of the id), so the trial of 300 looks like the whole, and
the next portion continues where it stopped. A new mark or a new place rule needs no second download.

### 3.2 Download and changes

- The title words come in 12 groups of at most 400 characters (`HEADCOUNT_TITLE_GROUPS`). After the first portion showed
  few beginners (12 of 183) the user asked for more words (*Claude* chose them): two groups of phrases that pair a
  beginner word with an IT word ("junior developer", "lehrstelle informatik", …), and four of more IT words. They are
  appended, so a download in progress carries on. Words that also name other trades make the gate drop some titles; the
  portion's funnel shows how many.

- State per source (`radar_source_sync`): the run's kind (all / changes), the group, the cursor, saved in one
  transaction with the page's postings. A stopped run continues there.
- The first request of a run gives the snapshot time. When the run ends, the next one asks `updated_since` that time
  minus one day; upserts make the overlap harmless.
- A posting is **closed** when `currentness` is `not_current` or no linked posting is listed. A loaded job that changed
  is loaded again with the next load (free; a changed text is read again).
- Known limit: a job the service merges or withdraws is not returned by any filter, so it stays open here.

### 3.3 Marks: left out, never deleted

- `radar_employer_marks`: the employer's normalised name, the reason (reseller, suspicious, not a real name, other),
  on or off. It applies to every source.
- A marked posting is not picked for a portion (no AI money on it); one already loaded gets `radar_jobs.excluded_reason`,
  which takes it out of `radar_universe`, the quality figures and the AI reading. Turning the mark off brings it back.
- The names are **not in Git** (the repository is public): the first marks come from
  `vendor-data/headcountlabs/excluded-employers.csv`; after that the page is where they are changed. A mark that was
  turned off is not turned on again by the file.
- The page also lists employers worth a look: several postings, mostly remote and naming many countries.

### 3.4 Duplicates

- Within the source: the same employer, with a canton in common or none known, and either the same text, or the same
  title with texts that share 85 %. Different places are different openings (*Claude*).
- Across sources: the intake gate, unchanged.

### 3.5 Fields

| Ours | From |
| --- | --- |
| id | `job_id` |
| title, company, text | `title`, `employer_name`, `description` |
| created | earliest `postings[].source_posted_at`, else `job_first_seen_at` with `date_estimated` |
| updated, closed | `job_updated_at`; closed as in §3.2 |
| cantons | Swiss entries of `locations` (region, then city), then the postings' own location |
| level | whole words of the title; the AI's answer wins (existing resolve rules) |
| workload | a percentage in the title |
| language, skills, IT or not | the AI (the source is not treated as IT-only) |

### 3.6 Pages

- Data Sources and Quality: "Headcount Labs" as a source. Steps: Source → Download → Portion → Load → AI reading. One
  primary button on each. The Portion step shows what the gate would do and what reading costs, before anything is
  stored. A source card, a data quality table (text, publication date, level, place, language, repeats, left out and
  why) and the marks.
- Overview, Jobs, Builder, Brief: filters **Level** (junior, middle, senior, not stated) and **Source**; level shown on
  each job; a first-seen date is said to be one.
- Attribution "Job data: Headcount Labs (https://headcountlabs.com), ODbL 1.0" on the source card and on such a job.

## 4. Steps

Each step ends with lint, type check, tests, build and a local commit.

| # | Step | Done |
| --- | --- | --- |
| 1 | This plan and the mockup | Done 2026-12-15 |
| 2 | Connector: adapter, places, client with quota guard, migration, resumable download, tests with a fake service | Done 2026-12-15 |
| 3 | Pipeline: portions, duplicates, marks, exclusion from figures and AI, quality per source, tests | Done 2026-12-15 |
| 4 | Data Sources and Quality: the Headcount Labs steps, card, quality table, marks | Done 2026-12-15 |
| 5 | Level and source filters on the market pages, tests | Done 2026-12-15 |
| 6 | Walkthrough in a browser on a copy of the database with fake services; docs; start the server | Done 2026-12-15 |

Before step 6 touches the real database, `.market-radar/postgres` is copied
(`.market-radar/postgres-backup-2026-12-15-headcount`).

### What the walkthrough found

On a copy of the database, with made-up postings, a fake model and every other outside request blocked: download,
portion of 300, load, AI reading, the rest, the market pages with the new filters, and 390 px (no sideways scroll).
Fixed on the way (*Claude*):

- A finished load did not open the AI step (this was so for TechMap and files too).
- The download message counted a posting once for each group that returned it.
- The data badge said "x28 sample" and the brief named one source; with several they are now all named.

**Not tried:** the live Headcount Labs service (no request was made) and a real AI reading of its postings. The first
real run is the user's: get one page, load a portion of about 300, check it on the Quality tab, then decide on the rest.

## 5. Risks

| Risk | What limits it |
| --- | --- |
| The live service answers differently from the docs | "Get one page first" tries it with one request; answers are kept whole, so a reader fix needs no new download. |
| The key has too little left | The cost and what is left are shown before reading; the reading stops cleanly and continues later. |
| The data leans senior and English, TechMap holds beginners only | Level and source filters; the beginner share already leaves beginners-only downloads out. |
| A reseller not on the list | The list of employers worth a look; marks can be added at any time. |
