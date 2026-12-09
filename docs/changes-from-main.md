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
| `/` Overview, `/[section]` (roles, skills, employers) | `/` Overview: key figures and eight panels that filter each other |
| `/analysis` | `/builder`: one or two dimensions as bars, heat map, trend or table; quick questions; CSV; every group opens its jobs |
| `/posting` | `/jobs` (list, 25 per page, CSV) and `/jobs/[id]` (one posting, with the origin and quote of each value) |
| `/export` | CSV on the Builder and on Jobs |
| `/studio`, `/studio/intake`, `/studio/clean` | removed (parked) |
| `/digests`, `/policy` | removed (parked) |
| — | `/quality` and `/review` for staff: how the data was built, and the spot check |
| — | `/signin`, `/settings`, and a left sidebar instead of the tab row |

Your ideas that came across: the analysis builder, ready-made questions (presets), CSV export, and going from a group to the postings behind it. They now run on the star schema, so a count in the Builder and the length of the job list for the same filter are always equal.

## Removed from this branch (still in `main` and in Git history)

- The flat `Posting` model and the synthetic market in code: `lib/market.ts`, `lib/analytics.ts`, `lib/bi.ts`, `lib/indicators.ts`, `lib/roles.ts`, `lib/records.ts`, `lib/reports.ts`.
- Data Studio intake and the clean database: `lib/imports.ts`, `lib/extraction.ts`, `lib/ai-extraction.ts`, `lib/clean-records.ts`, `lib/batch.ts`, `lib/assets.ts`, `lib/speech.ts`, `lib/vendor-formats.ts`, `db/002-clean.sql`, `scripts/intake-private.ts`, `scripts/macos-ocr.swift`.
- Digests, feeds and policy: `lib/digests.ts`, `lib/delivery.ts`, `lib/feeds.ts`, `lib/feed-jobs.ts`, `lib/editorial.ts`, their scripts and actions.
- The direct OpenAI integration. All AI calls go through OpenRouter with `data_collection: deny` (decision R7).
- Dependencies `exceljs` and `@aws-sdk/client-s3`; environment variables for OpenAI, OCR, Whisper, S3, Resend digests, feeds and the clean database.

These are parked, not dropped (R8): e-mail digests, people and policy (BFS, SEM), file intake with OCR and transcription, and saved reports can come back on the new model.

## Added

- The star schema (`db/002_reference.sql`, `db/003_pipeline.sql`) with ESCO occupations and skills in four languages and our catalogues in `config/`.
- The pipeline: load and clean x28 (personal data removed), map tags to ESCO, enrich with AI (every value needs a quote found in the text), resolve x28, AI and manual values field by field. The AI wins `is_it` and `role_family` conflicts (R6); each conflict stays as an issue.
- A separate demo database for guests, generated from hand-written distributions with fictional employers (`lib/sources/demo`); the session alone picks real or demo data.
- Commands `npm run taxonomy`, `pipeline`, `evaluate`, `demo`; tests on generated data only.
- Next.js 16.3.6 → 16.5.1 (and `eslint-config-next`).

## Found on `main`

- `/analysis` logs a hydration mismatch. In `app/analysis/trend.tsx`, `<title>{line.label} · {months[i]} · {count}</title>` renders as several text pieces, and the browser joins them. One template string fixes it: ``<title>{`${line.label} · ${months[i]} · ${count}`}</title>``.
- `main` pins Next.js 16.3.6; this branch uses 16.5.1.

## Questions for you

1. Does x28 also deliver the Excel workbook that `lib/vendor-formats.ts` read? Our adapter reads the JSON export. If both are needed, the workbook becomes a second reader in `lib/sources/x28/`.
2. Which parked feature should come back first, and for whom: digests for coaches, intake for supplier files, or saved reports?
3. Intake and transcription used OpenAI directly. Can they move to OpenRouter (no data retention), so there is one AI provider?
4. How do you want to review this: one pull request into `main` after the demo, or smaller ones (data model and pipeline first, then pages)?
