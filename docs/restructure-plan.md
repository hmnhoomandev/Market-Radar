# Market Radar: restructure plan

Status: direction set by the user on 2026-12-09; the details are Claude's proposal. Branch: `feature/restructure`, created from `feature/mvp-skeleton` at dae8fa9, the merge with Human's `main`.
Target: an intermediate demo on the morning of 2026-12-10.

`feature/mvp-skeleton` and Human's `main` stay as they are. If this version is not accepted, either can still be shown.

## 1. Why

A review on 2026-12-09, run as a guest and as staff on every page, found the following problems:

- **Real data is hidden.** After sign-in, Overview, Analysis, Role explorer and Skill explorer still show the synthetic data. "Real dataset" shows zeros, because those pages read `radar_postings`, while the 357 x28 postings live in the star schema. Only Market explorer and Data quality show them.
- **Three data stores:**
  - 1,000 synthetic postings generated in code (`lib/market.ts`);
  - Human's intake and clean databases, both empty locally;
  - our star schema with ESCO, AI and checks.
- **Six pages show the same postings with different vocabularies:**
  - Human's pages: Overview, Analysis, Role explorer, Skill explorer and Employers. They use 10 roles and Junior / Intermediate / Senior.
  - Our Market explorer uses 17 role families, entry level and ESCO skills.
- **Ten tabs in one row**, mixing market views, admin tools and empty pages: People & policy has no records, Email digests previews synthetic data only.
- **Two AI integrations:**
  - Human's intake and transcription call OpenAI directly;
  - our pipeline uses OpenRouter with `data_collection: deny` (D4).
- **Mixed visual styles and code layout:**
  - Analysis draws its bars as green browser-default meters;
  - `app/explorer.tsx` and `app/explorer/` are different things;
  - 30 loose files in `lib/`;
  - two x28 adapters.

## 2. Goal

One product on one data model:

- Guests see the same pages and charts as staff, filled with clearly labelled synthetic data.
- Staff see the real data.
- The interface is plain and consistent: each page and each chart says in a line what it shows and how it was counted.
- Human's useful ideas are rebuilt on our model:
  - the analysis builder;
  - presets;
  - CSV export;
  - going from a group to the postings behind it.

## 3. Decisions

| # | Decision |
|---|---|
| R1 | **The star schema is the only data model.** On this branch the following go: Human's flat `Posting` model and their pages, Data Studio intake, the clean database, batch edits, digests and policy. They remain in Git history and on `main`. |
| R2 | **Demo data lives in a separate demo database with the same schema.** `npm run demo` fills it from the `config/` catalogues and a generator. The generator's distributions are hand-written, not derived from x28, because the x28 rights are still open. |
| R3 | **The session chooses the database:** guests get the demo, staff get the real one. No URL parameter switches it, and a guest request never opens the real database. |
| R4 | **Every page states its data.** In demo it says "Synthetic demo data · sign in for the real market". For staff it says "x28 sample · 357 postings · as of 1 Dec 2026". |
| R5 | **Navigation by task, in a left sidebar** that collapses to icons (chosen by the user on 2026-12-09 from the mockups: variant A's pages with the menu on the left). Market (everyone): Overview, Builder, Jobs. Data (staff only): Quality. At the bottom: Settings, and Sign in or Sign out. Sign-in moves to `/signin`. |
| R6 | **The AI wins `is_it` and `role_family` conflicts**, accepted by the user on 2026-12-09. It replaces "x28 wins (provisional)" in data-model §4. The conflict issue is still recorded for review. |
| R7 | **One AI provider:** OpenRouter with `data_collection: deny` (D4). |
| R8 | **Parked, not dropped.** These come back on the new model after the demo: email digests, people and policy (BFS, SEM), file intake with OCR and transcription, and saved reports. |
| R9 | The interface stays in English (Claude's assumption, as on `main`). |
| R10 | The new data source the user received comes after the demo, as a second adapter in `lib/sources/`. |
| R11 | **Page layout from mockup variant A:** a short page title and one-line lead, a filter bar that stays at the top, a row of key figures, then sections titled as questions ("Where are the jobs?", "Which roles?", …). Each panel ends with a "How we count" line. Hard and soft skills share one panel with a switch. |

## 4. Target structure

### Pages

| Path | Who | What |
|---|---|---|
| `/` | everyone | **Overview:** key figures and nine panels with cross-filtering (today's `/explorer`), and a link to "show these postings". |
| `/builder` | everyone | **Builder**, the idea of Human's `/analysis` on our metrics. Pick a dimension and an optional second one, then a view: bars, heat map, monthly trend or table. Includes presets, CSV, and a click on a group opens the jobs behind it. Its dimensions are the filter dimensions (role family, occupation, canton, hard skill, soft skill, language, language set, employer, experience, education, entry level) plus month. That makes every drill-down an ordinary filter link. |
| `/jobs` | everyone | **Jobs:** the postings that match the filter, 25 per page, with CSV. |
| `/jobs/[id]` | everyone | **One posting:** each field with its origin (source, AI, rule) and the AI's quote; skills and languages. Staff also get the link to the original. |
| `/quality` | staff | **Data quality:** a short summary first (loaded, kept, mapped, AI accuracy, open issues); the existing sections follow, folded. `/review` is reached from here. |
| `/signin` | everyone | Sign-in form: local editor password or staff account. |
| `/settings` | everyone | The signed-in account, the data shown (database, source, as-of date) and the sidebar preference; links to the docs. |

These are removed: `/analysis` (Human's), `/roles`, `/skills`, `/employers`, `/digests`, `/policy`, `/posting`, `/export` and `/studio/*`.

### Code

```
app/
  (market)/         page.tsx (Overview), builder/, jobs/
  (data)/           quality/, review/
  signin/
  components/       shell, panel, charts, filter bar, data banner
  style.css         brand tokens and layout; components use CSS modules
lib/
  auth/             sessions, sign-in, staff accounts
  data/             connections, migrations, the real/demo choice
  sources/          one adapter per source: x28/, demo/
  pipeline/         load, map, enrich, resolve, review (source-independent)
  taxonomy/         ESCO sync and our catalogues
  ai/               OpenRouter
  metrics/          dashboard metrics, builder, job lists
  domain/           ids, vocabulary, types
db/                 001 (staff accounts only), 002_reference, 003_pipeline
```

### Data

| Database | Local | Production | Filled by |
|---|---|---|---|
| Real | `.market-radar/postgres` | `DATABASE_URL` | `npm run taxonomy`, `npm run pipeline` |
| Demo | `.market-radar/postgres-demo` | `DEMO_DATABASE_URL` | `npm run demo` (catalogues, a fixed list of ESCO occupations, generated jobs) |

## 5. Steps

Each step ends with lint, typecheck, tests and build, then a browser check and a local commit. Nothing is pushed. If the night runs short, checkpoints A and B are each presentable on their own.

| # | Step | Result | Status |
|---|---|---|---|
| 1 | This plan, the branch | `docs/restructure-plan.md` | ✅ |
| 2 | AI wins `is_it` and `role_family` conflicts (R6) | `resolve.ts`, data-model §4 and §8 item 30, tests. Re-applied on the sample: 62 jobs are now non-IT (was 37), so the universe is 286 (was 311); entry level 54.5%; open issues 123, because a job the AI moves out of IT also gets a role-family conflict | ✅ |
| 3 | New skeleton: collapsible left sidebar with grouped navigation, data banner, `/signin`, `/settings`, dashboard moved to `/`; Human's pages, libraries, scripts and tests removed; clean database dropped; `001.sql` trimmed; `.env.example` and CI updated | **Checkpoint A:** a clean app with the real data for staff. Done: Overview at `/` with panel titles as questions and one skills panel with a hard/soft switch (`skills=soft` in the URL); sticky filter bar on wide screens; sidebar state in the `radar_sidebar` cookie; unused `exceljs` and `@aws-sdk/client-s3` removed; the Dockerfile copies `config/`; the README is an interim version until step 9. Guests see a "demo data is not loaded" panel until step 4 | ✅ |
| 4 | Demo database: generator in `lib/sources/demo`, `npm run demo`, database chosen by session, banners | **Checkpoint B:** guests see the same dashboard on demo data. Done: `lib/db.ts` opens a real and a demo database; the demo fills itself on the first guest visit and `npm run demo` rebuilds it; 900 postings from hand-written distributions (Claude's), 42 fictional employers, 37 ESCO occupations, texts in DE/FR/IT/EN with quotable evidence for step 6; a stepped trend so that "What is rising or falling?" has a story (Data Scientist / AI up, ERP / SAP down); panel footers name the source; `tests/demo.test.ts` | ✅ |
| 5 | Builder | `/builder` with presets, four views, CSV, drill-down to jobs. Done: compare any of 15 dimensions, optionally split by a second; bars, heat map, trend (the 4 largest groups over the last 12 complete months) and table; jobs or share of row/month; six quick questions; the Overview filter applies in full and can be extended in the side panel; every bar, cell and point links to `/jobs?…` with the exact filter, or is not a link when the group cannot be expressed as one (for example "not open to beginners"); CSV export guarded against spreadsheet formulas; copy link; series colours checked for colour blindness (Claude's choice); `tests/builder.test.ts`. The `/jobs` links answer from step 6 | ✅ |
| 6 | Jobs list and posting page | `/jobs`, `/jobs/[id]`, CSV. Done as in the jobs mockup: the list (25 per page, newest or oldest first) beside the selected posting; on narrow screens one or the other, with a way back. The list holds exactly the jobs the Overview and the Builder count, and both link to it ("Show these jobs"). A posting shows each value with its origin (x28, AI, rule, staff), whether x28 and the AI agree, and the AI's quote; skills, the skills they imply, and languages, each with its quote on hover. The posting text itself is never shown. Staff also get the link to the original and a URL column in the CSV. `/jobs/[id]` opens any posting, also one left out of the counts, with the reason; an unknown id explains that real postings open only for staff. The CSV helper is shared with the Builder; `tests/jobs.test.ts` | ✅ |
| 7 | Data quality, summary first | `/quality`. Done: five numbers first (loaded, counted, mapped, AI accuracy, open issues), each with one line of context; then every existing section folded, with its status in the folded line, in the order of the data's path (sample, mapping, AI, spot check, issues, then reference data, role families, runs). AI accuracy pools the spot-check verdicts on single values (Claude's choice: the lists keep their own precision and recall in the section). "Check postings" leads to `/review`; open issues link to the posting page | ✅ |
| 8 | Tidy-up: `lib/` and `app/` folders as in §4, one set of styles, plain-language texts, empty states, mobile check | Done: `lib/auth/` (session, staff), `lib/data/` (db, dataset), `lib/sources/x28/` (adapter, projection), imports rewritten by a script; formatting in `lib/format.ts`; filter chips are one component with one stylesheet on the Overview, the Builder and Jobs ("Clear all" everywhere, keeping panel settings); `SourceLine` in `app/components`. Empty states: the Overview says when nothing matches instead of drawing zeros, the Builder trend too; the period chip reads "Jan 2020". Every page checked as guest and staff, desktop and phone: no overflow, no console errors | ✅ |
| 9 | Docs and hand-over: short README, `docs/architecture.md`, demo script, "what changed compared with `main`" for Human; final pass as guest and staff | Done: README with all pages and a docs table; `docs/architecture.md`; `docs/demo.md` rewritten for this app (12 minutes, guest then staff, numbers checked in the browser); `docs/changes-from-main.md` against Human's `main` at `f7cee31`, with the hydration fix for `/analysis` and four questions. Final pass along the demo script as guest and staff: every number as written, no console errors | ✅ |

## 6. Working rules

- The MVP plan's working rules still apply (`docs/mvp-plan.md` §11):
  - x28 data never goes into Git;
  - keys stay in `.env.local`;
  - stop the dev server before scripts and the build;
  - judgments made on the user's behalf are marked as Claude's.
- Demo data is generated, never copied or derived from x28.
- Removing something from Human's code is fine on this branch. The hand-over note lists what went and why.

## 7. After the demo

- The new data source, through `lib/sources/<name>`.
- The parked features (R8) on the new model.
- Earlier proposals:
  - a "fits Powercoders graduates" figure;
  - weekly snapshots for real trends;
  - remote and workload panels;
  - employer industries;
  - real canton boundaries on the map;
  - a comparison mode.
