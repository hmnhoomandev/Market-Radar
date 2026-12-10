# What changed compared with `main`

For Human. This branch, `feature/restructure`, starts from your `main` at `f7cee31`: it was merged into `feature/mvp-skeleton` at `dae8fa9`, and this branch continues from there. Nothing is pushed yet. Your `main` and `feature/mvp-skeleton` are unchanged and can still be shown.

The plan and its decisions (R1–R11) are in `docs/restructure-plan.md`; the code layout is in `docs/architecture.md`.

## Why

A review of every page on 2026-12-09, as a guest and as staff, found:

- three data stores: 1,000 synthetic postings generated in code, the intake and clean databases, and our star schema;
- the real x28 postings were visible on only two pages;
- six pages showed the same postings with different vocabularies (10 roles and Junior / Intermediate / Senior on one side, 17 role families and entry level on the other);
- ten tabs in one row, and two AI providers.

The goal is one product on one data model, where guests see the same pages as staff, filled with labelled demo data.

## Pages

| On `main` | On this branch |
|---|---|
| `/` Overview, `/[section]` (roles, skills, employers) | `/` Overview: four key figures with their change, three insight cards and nine panels that filter each other |
| `/analysis` | `/builder`: one or two dimensions as bars, heat map, trend or table; quick questions; CSV; every group opens its jobs |
| `/posting` | `/jobs` (list, 25 per page, CSV) and `/jobs/[id]` (one posting, with the origin and quote of each value) |
| `/export` | CSV on the Builder and on Jobs |
| `/studio`, `/studio/intake`, `/studio/clean` | removed (parked) |
| `/digests` | removed (parked): e-mail needs a provider and a scheduler; `/brief` gives coaches the same content to print or copy |
| `/policy` | `/policy` People & policy, for staff, with your editorial rules (below) |
| — | `/brief`: a one-page brief for coaches about one month of a selection |
| — | `/reports` for staff: saved Overview and Builder views |
| — | AI Radar: a chat on every page that answers from the same data, with the charts behind each answer |
| — | `/quality` and `/review` for staff: how the data was built, and the spot check |
| — | `/signin`, `/settings`, and a left sidebar instead of the tab row |

Your ideas that came across: the analysis builder, ready-made questions (presets), CSV export, and going from a group to the postings behind it. They now run on the star schema, so a count in the Builder and the length of the job list for the same filter are always equal.

## Removed from this branch (still in `main` and in Git history)

- The flat `Posting` model and the synthetic market in code: `lib/market.ts`, `lib/analytics.ts`, `lib/bi.ts`, `lib/indicators.ts`, `lib/roles.ts`, `lib/records.ts`, `lib/reports.ts` (that name now holds the saved reports).
- Data Studio intake and the clean database: `lib/imports.ts`, `lib/extraction.ts`, `lib/ai-extraction.ts`, `lib/clean-records.ts`, `lib/batch.ts`, `lib/assets.ts`, `lib/speech.ts`, `lib/vendor-formats.ts`, `db/002-clean.sql`, `scripts/intake-private.ts`, `scripts/macos-ocr.swift`.
- Digests and feeds: `lib/digests.ts`, `lib/delivery.ts`, `lib/feeds.ts`, `lib/feed-jobs.ts`, their scripts and actions. `lib/editorial.ts` came back as `lib/context.ts` (below).
- The direct OpenAI integration. All AI calls go through OpenRouter with `data_collection: deny` (decision R7).
- Dependencies `exceljs` and `@aws-sdk/client-s3`; environment variables for OpenAI, OCR, Whisper, S3, Resend digests, feeds and the clean database.

Saved reports and people and policy came back on the new model (below). Still parked (R8): e-mail digests and file intake with OCR and transcription.

## Added

- The star schema (`db/002_reference.sql`, `db/003_pipeline.sql`) with ESCO occupations and skills in four languages and our catalogues in `config/`.
- The pipeline: load and clean x28 (personal data removed), map tags to ESCO, enrich with AI (every value needs a quote found in the text), resolve x28, AI and manual values field by field. The AI wins `is_it` and `role_family` conflicts (R6); each conflict stays as an issue.
- A separate demo database for guests, generated from hand-written distributions with fictional employers (`lib/sources/demo`); the session alone picks real or demo data.
- Commands `npm run taxonomy`, `pipeline`, `evaluate`, `demo`; tests on generated data only.
- Next.js 16.3.6 → 16.5.1 (and `eslint-config-next`).

## Your features on the new model

`docs/insights-plan.md` phase B; decisions I10–I12 there. Claude chose the details below on the user's behalf; please check them.

- **Saved reports** (`/reports`, `lib/reports.ts`, `db/004_reports.sql`): **Save** on the Overview and the Builder stores the page address under a name suggested from the filter. Every signed-in colleague sees every report; the author or an editor renames or deletes it. A report opens with today's data, not a frozen copy.
- **Brief for coaches** (`/brief`, `lib/metrics/brief.ts`): what a digest would send, on one page instead of by e-mail. One month of a selection (by default the last complete month): new postings, employers, open to beginners, for our learners, the roles and technologies asked most, what beginner jobs ask for, the employers hiring beginners directly and the skills on the rise. **Print** prints the sheet alone on one A4 page; **Copy as text** copies it with the link.
- **People & policy** (`/policy`, `lib/context.ts`, `db/005_context.sql`): your `lib/editorial.ts` model with its rules unchanged: an HTTPS reference on admin.ch or ch.ch; a statistic needs a population, a unit, a number and the disclosure check; fewer than 5 people show as suppressed; a change to a published record keeps the published version until it is published, unless the type changes. Differences:
  - the table is `radar_context` (your `radar_policy` plus `author_id`, `reviewer_id`, `published_at` and a status check);
  - publishing needs a tick: "I opened the official source and every detail matches it"; the card then says who checked it and when;
  - the page is for signed-in staff only, because guests never open the real database (R3); on `main`, published records were public;
  - units "people" and "persons" are suppressed below 5, and a reference with a port is refused;
  - your two SEM records return as drafts through **Add the SEM starter drafts**; nothing is published on its own.

## Found on `main`

- `/analysis` logs a hydration mismatch. In `app/analysis/trend.tsx`, `<title>{line.label} · {months[i]} · {count}</title>` renders as several text pieces, and the browser joins them. One template string fixes it: ``<title>{`${line.label} · ${months[i]} · ${count}`}</title>``.
- `main` pins Next.js 16.3.6; this branch uses 16.5.1.

## Questions for you

1. Does x28 also deliver the Excel workbook that `lib/vendor-formats.ts` read? Our adapter reads the JSON export. If both are needed, the workbook becomes a second reader in `lib/sources/x28/`.
2. Saved reports, the brief and People & policy are back. Should e-mail digests come back as the brief sent by e-mail (it needs an e-mail provider and a scheduler), and is intake for supplier files still needed?
3. Intake and transcription used OpenAI directly. Can they move to OpenRouter (no data retention), so there is one AI provider?
4. How do you want to review this: one pull request into `main` after the demo, or smaller ones (data model and pipeline first, then pages)?
5. Should publishing on People & policy need a second editor (four eyes)? Now the editor who saved a draft may publish it, so a team with one editor can work.
6. Your two SEM records: are the figures (71,762 people with status S at the end of 2025; the extension to 4 March 2028) the ones you checked against SEM? They wait as drafts until someone checks them.
