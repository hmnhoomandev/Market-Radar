# Market Radar for Powercoders

Swiss labour-market intelligence using one dataset per environment and two discovery paths. The public demo contains 1,000 synthetic postings, 90 in each of ten target role families and 100 across three other occupations. The initial snapshot covers June–November 2026. The baseline includes four posting languages, missing locations and multi-canton examples. There are **0 verified real postings**. Counts and real coverage by source, language, role and period remain empty until approved intake.

## Local startup

Use Node.js 22 or newer. Run `npm ci` and `npm run dev`, then open http://localhost:3000. The Data Studio path is `/studio`.

For editor workflows, copy `.env.example` to `.env.local`, set `LOCAL_DATABASE=1` and choose a private `EDITOR_PASSWORD`. Set `SESSION_SECRET` to a random value of at least 32 characters, for example with `openssl rand -hex 32`. Restart the app and sign in at `/studio`. Embedded PostgreSQL and private source files are stored under the ignored `.market-radar/` directory by default. Use `LOCAL_HTTP=1` only for a local production build served over loopback HTTP. For external PostgreSQL, provide `DATABASE_URL` and use a private persistent asset directory outside the public web root. The server applies the idempotent initial schema on first database use. The shared development editor password is available with embedded PostgreSQL. Shared PostgreSQL deployments use individual staff accounts. Administrators can run the same schema through `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/001.sql`.

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` before releasing. The tests use synthetic fixtures and an isolated embedded PostgreSQL directory. For the Chrome end-to-end check, start an isolated loopback instance with empty `LOCAL_DATABASE_DIR` and `PRIVATE_ASSET_DIR`, then run `node scripts/browser-check.mjs` with `RADAR_TEST_URL`, `RADAR_TEST_EDITOR_PASSWORD`, and `RADAR_CHROME_PATH` if using an installed Chrome binary.

## Deployment

Build with `npm ci` and `npm run build`, then serve using `npm start` behind HTTPS. A shareable preview sets `RADAR_DEMO_ONLY=1` and uses an environment without credentials or database access. For a Vercel preview, import this repository into an eligible organisation project using the Next.js preset and omit editor, database and asset settings. Vercel Hobby is for personal, non-commercial use. An internal rollout requires an eligible host and separate, access-controlled infrastructure. See the [Vercel fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines).

`app/` contains pages and authorisation-checked server mutations. `lib/` contains analytics, mapping, and database operations. `db/001.sql` defines sources, imports, canonical postings, observations, revisions, editorial items, digest settings and delivery records. Keep raw vendor files outside Git. The asset library supports a private local directory or a private S3 bucket. Individual staff accounts have viewer or editor access.

## Requirements matrix

| Source | Requirement | Implementation | Verification status |
| --- | --- | --- | --- |
| Supplied specification | Market Overview, both discovery paths, filters and evidence | `/`, `/roles`, `/skills`, `/posting`, `/export` | Synthetic fixtures and analytics tests |
| Supplied specification | Digests | `/digests`, `lib/digests.ts` | Local preview, idempotent test recording and scheduler command. Live delivery unverified |
| Supplied specification | Employers, population statistics and regulation | `/employers`, `/policy` | Employer drill-down, manual editorial review and archive. SEM population and protection-status references available as editor drafts |
| Supplied specification | Sources and Data Studio | `/studio`, `lib/records.ts` | File mapping, single and batch corrections, archive, explicit publication, deduplication, staff roles and source rights tested locally |
| Supplied specification | Document intake | `lib/imports.ts`, private document library | Originals retained privately. Optional local extractors plus an opt-in provider adapter. Live AI provider unverified |
| x28 and Jobfile | Real postings and publication rights | Source catalogue and mapping templates | Vendor formats, access and commercial terms pending |
| Supporting materials | Project attachments, later Bettina notes, vendor correspondence | Confirmed decisions from supplied specification | Supporting materials unavailable in the initial workspace |

National counts count each canonical posting once. Canton counts can overlap. The demo snapshot assumes ads with missing closure dates remain active. Imports match an external identifier within a source when present, then title, employer and date across sources. A repost on a new date may remain separate. Imported values and editorial corrections are stored independently. Corrections remain in draft until published and survive reimports.

## Extending intake

Add a deterministic adapter to `parseFile` in `lib/imports.ts` that returns named cells and stable row or page references. Extend the multilingual aliases there or save a reusable mapping from the import preview. Authorised structured URLs can be refreshed manually or through the feed worker. Full ESCO mapping remains pending. The default deployment has no external assets, and the interface uses native scrolling and original CSS charts.

The accessible [hackaton](https://github.com/ivanslavinskyi/hackaton) and [market_radar](https://github.com/markandrewc/market_radar) prototypes show separate backend and frontend starting points. This repository documents a single startup path and shared definitions for both discovery views. The 3Alumni repository was unavailable via public browsing. Layout references included [Huehaus](https://huehaus.design/) and [Lofty Lab](https://craftwork.design/product/lofty-lab). No reference artwork is included.

For optional local extraction, set `PDFTOTEXT_PATH` to an installed Poppler `pdftotext` binary, `DOCX_TEXTUTIL_PATH` to macOS `/usr/bin/textutil`, and `TESSERACT_PATH` to an installed Tesseract binary with approved language packs. Set `OCR_LANGUAGES` to a Tesseract language expression such as `deu+fra+ita+eng`. Configure these only in the private editor environment. Extracted text is visible to editors alongside the original. Key-value text can enter the mapping workflow. Other readable documents remain available for manual review.

An administrator can enable manual structured-feed refreshes through `AUTHORIZED_FEED_ORIGINS`, a comma-separated list of exact trusted public HTTPS origins. Only list vendor origins approved for this use. Select **Authorised structured feed** in Data Studio and provide a URL ending in a supported file extension. Refresh creates a new review run with the existing mapping template. Redirects are rejected. Leave the setting empty on public previews.

Run `npm run digests:run` periodically using the deployment scheduler and a shared PostgreSQL database. The command records a local preview per completed week or month in the configured timezone. For a live synthetic delivery, securely configure `RESEND_API_KEY`, `DIGEST_FROM` using a verified sender, `DIGEST_APPROVED_RECIPIENT` and `DIGEST_BASE_URL`. For individual staff digests, list the approved staff email addresses in `DIGEST_APPROVED_RECIPIENTS`, separated by commas. The worker uses the signed-in staff account address for each personal subscription and skips delivery unless that address is approved. Its status distinguishes provider acceptance from a local test. Run the worker in the same environment as the site so it can access digest settings.

The dashboard uses the original [Powercoders wordmark](https://powercoders.org/wp-content/uploads/2022/10/powercoders-logo-1.svg) from the organisation's website. Its burgundy accent informs the interface palette. The wordmark remains an unmodified local asset.

### Staff and storage

Create a staff account with `npm run staff -- set <email> <viewer|editor>` and supply the password over stdin from a secure prompt rather than a command argument. For example, in zsh run `read -rs 'RADAR_STAFF_PASSWORD?Staff password: '; printf '%s' "$RADAR_STAFF_PASSWORD" | npm run staff -- set editor@example.org editor; unset RADAR_STAFF_PASSWORD`. The password must be 16–256 characters. Re-running the command rotates credentials and invalidates existing sessions. Use `npm run staff -- disable <email>` to revoke access. Sign in through `/studio` from the staff deployment. Use HTTPS and your host's request throttling for that deployment.

For S3, configure an organisation-managed bucket with public access blocked and provide `PRIVATE_ASSET_BUCKET` and `AWS_REGION`. Grant the runtime role access only to get and put objects under `market-radar/`. The application serves originals through the editor-only download route. Existing local assets continue to use their original files. The test suite verifies the local storage path. Live S3 requires the organisation's bucket and credentials.

Data Studio batch corrections apply to one source, optionally limited to an exact role, and affect up to 100 records at a time. A preview shows each original value. Saving checks that the records still match the preview and creates review revisions. Publication remains an explicit editor action.

Schedule `npm run feeds:run` on the deployment worker using shared PostgreSQL. Weekly and monthly sources get one run per completed Swiss reporting period. The worker records attempts and retries and sends successful imports to review. Local tests use an injected transport. Live vendor endpoints require permission and `AUTHORIZED_FEED_ORIGINS`.

To enable the optional AI adapter, supply `RADAR_OPENAI_API_KEY` and `RADAR_OPENAI_MODEL` in the private environment. Select **External AI processing authorised** only for sources whose rights permit that processing. An editor explicitly selects readable text for extraction. It returns draft posting candidates with source offsets and keeps the original available for review. Structured spreadsheets and JSON continue through deterministic parsing first. Provider tests use a simulated response.

Data Studio also lets editors add and enable or disable tracked role families. These choices control the overview’s tracked-role count. Other occupations remain discoverable. Staff viewers and editors can manage their own digest settings. A staff member cannot read or change another account’s preferences.

An individual staff account can preview a digest of published market data. The delivery worker requires `DIGEST_ALLOW_REAL=1` in the private environment as well as an approved recipient before sending a published-data digest. Leave this flag unset until source agreements permit the aggregate email. Public analytics and digests use bundled synthetic fixtures even when a private database is configured.

## Phase 1 audit and handoff

This audit compares the original product request and redesign request with the repository. Phase 2 supplier files and the newly requested ingestion and BI expansion are outside this release. No supplier sample is included or used in the demo.

| Prior request | Work already shipped | Phase 1 gap and disposition |
| --- | --- | --- |
| Repository, reviewable milestones, public-safe previews and handoff | Main branch history, CI, official Powercoders wordmark, responsive design, synthetic previews and setup documentation | Demo refreshed and verified for this milestone. Stable organisational hosting requires a connected host and private runtime credentials. |
| Level 1 roles, skills, market demand, filters, drill-downs and export | Two discovery paths, editable tracked roles, filterable results, posting evidence and CSV, national and canton counts | Added explicit snapshot-date selection, validated date parameters, date-consistent drill-downs, seniority and internship comparisons, and source coverage counts. Coverage changes and full multi-source attribution remain limited by the current posting model. |
| Level 2 digests | Personal settings, local test records, recipient approval, weekly/monthly worker and retry keys | Added staff previews of published market data and separately gated real-data delivery. Live sending and scheduler deployment still require approved recipient, provider and hosting credentials. |
| Level 3 employers, population statistics and regulation | Employer directory, editorial review, aggregate statistics and official reference drafts | Kept existing publication controls. There is no comprehensive verified real coverage without approved sources. |
| Level 4 sources, imports and Data Studio | Source catalogue, file mapping and templates, audit revisions, de-duplication, batch correction, publication, scheduled feeds, staff accounts and private assets | Discovered and closed a public boundary gap: anonymous analytics and digest previews now use only bundled demo rows, including on a staff installation. Real vendor mapping, expanded media ingestion and more complete provenance belong to the approved intake work. |
| PostgreSQL, extraction and provenance | Embedded and external PostgreSQL paths, local assets/S3 adapter, local document extractors, opt-in AI, exact-quote evidence checks | Private deployment, live S3, live AI, OCR and feed integration are pending verification. ESCO coverage, richer identifiers and durable multi-stage media extraction remain open. |
| Real and synthetic data | 1,000 synthetic postings with cross-industry roles and distinct dataset modes | Zero approved real postings in this release. New attachments are reserved for Phase 2. |
| Research, visual checks and end-to-end verification | Public reference review, CI, local spreadsheet and browser fixtures, and redesigned Powercoders UI | Original private correspondence and inaccessible references remain unverified. Scope at this checkpoint is the prompts and workspace available in this conversation. |

## Phase 2 private intake and clean data

Data Studio keeps original files in private storage and tracks each intake in the first database. Structured uploads open a mapping preview and working rows can be corrected there. Unknown extensions, media, and documents with unavailable extractors are retained for review. The maximum upload is 32 MB, with a 4 MB and 10,000-row limit for direct structured parsing. Malformed inputs remain attached to their run for retry. Use **Add or correct a transcript** for a retained document or media file. Existing PDF, DOCX and OCR tools are optional. For local media transcription, configure `WHISPER_PATH` to the OpenAI Whisper CLI, `WHISPER_MODEL_PATH` to an installed local model checkpoint, and make ffmpeg available to the runtime. The manual transcript workflow works without these tools.

**Send valid rows for review** stores typed, validated candidates in a separate database and adds them to the editor review queue. The clean view includes row references and counts. Repeated runs retain their own evidence while canonical postings are deduplicated in the existing publication workflow. For embedded development set `LOCAL_DATABASE=1`. Optionally set `LOCAL_DATABASE_DIR` and `LOCAL_CLEAN_DATABASE_DIR` to distinct directories. For a hosted environment configure `DATABASE_URL` and `CLEAN_DATABASE_URL` for different private databases. The application applies `db/001.sql` to intake and review, and `db/002-clean.sql` to clean candidates. An interrupted staging run can be repeated. The private originals and clean database stay disconnected in `RADAR_DEMO_ONLY=1`.

To load a trusted local sample without granting publication or external processing rights, use `npm run intake:private -- "Source label" "/absolute/path/to/file" --stage`. Omit `--stage` to retain or inspect an original without staging. The command prints aggregate validation counts only. Supplier samples used for local verification must remain outside Git and public deployments.

The supported supplier adapters handle a nested job API response and workbook exports with a preamble. Envelope credentials and spreadsheet contact columns stay out of parsed working rows. A feed creation timestamp is carried with an explicit date-basis indicator. Employer headquarters and advertised work location are separate. Unknown or ambiguous work locations remain unknown. Clean records include role, employer, source date and basis, location where supported, employment and language fields, and technical and transversal skills with their evidence method. Supplier tags and conservative term matches count as mentions unless explicit evidence supports a stronger status. Age and gender are not inferred about candidates, employers, or staff. The initial dictionary is a small multilingual set, not a full ESCO mapping. [ESCO skills methodology](https://esco.ec.europa.eu/en/node/615) · [Eurostat and Cedefop Skills-OVATE](https://cros.ec.europa.eu/topic/skills-ovate)

For a live AI test, create an organisational project key in [OpenAI API keys](https://platform.openai.com/api-keys). Set `RADAR_OPENAI_API_KEY` and `RADAR_OPENAI_MODEL` in the private runtime only. The adapter uses Structured Outputs and requires an explicit editor action and a source with external processing authorised. For a structured row it sends only the selected description, proposes literal skill matches and retains the mapped source values. For an unstructured file it sends the selected readable text after local extraction or a supplied transcript. Confirm that the selected content itself is appropriate to submit before enabling external processing. Start with a synthetic document. Claude and Gemini would require their own adapters and are not configured by a different key in this release.

## Presentation and analysis

- `/studio/intake` is the first database view. Staff editors can open a run, inspect the source and original, and correct inputs. Visitors see a synthetic workflow example.
- `/studio/clean` is the second database view. Staff editors see deduplicated private candidates with evidence references. Visitors see bundled synthetic postings.
- `/analysis` runs one-, two- and three-dimension comparisons, bar charts, heat maps, tables, presets and CSV exports. Use `/analysis?data=review` after editor sign-in to show private staged records. Chart totals use distinct posting IDs within each group. Skills and locations can overlap across groups.

On macOS, an optional local Vision OCR executable can be compiled with `swiftc scripts/macos-ocr.swift -o .market-radar/macos-ocr` and configured as `TESSERACT_PATH` using its absolute path. This executable follows the application's existing image OCR invocation and prints text to standard output. Apple Vision language support can vary by macOS version. The private presentation uses the two existing databases under `.market-radar/phase-2-reviewed`. Keep this directory and private runtime settings excluded from Git.

On the presentation Mac, run `npm run build` once, then `sh scripts/presentation.sh demo` and `sh scripts/presentation.sh private` in separate terminals. The demo is at http://127.0.0.1:4331/analysis. The private workspace is at http://127.0.0.1:4332/studio. For the private sign-in, leave email blank and use the `EDITOR_PASSWORD` value from the ignored, owner-readable `.market-radar/presentation-local.env` file. Both listeners bind to loopback.

### Production runtime

Use the supplied `Dockerfile` to build the application without copying local files, secrets, or supplier assets. `compose.production.yml` starts the application on the host's loopback interface and a five-minute feed/digest worker. Point an organisation-managed HTTPS reverse proxy at port 3000. Before starting Compose, configure the private environment file with distinct `DATABASE_URL` and `CLEAN_DATABASE_URL`, a high-entropy `SESSION_SECRET`, and an organisation-approved asset store. Provision staff through `npm run staff` in that environment. Supply approved provider settings only for enabled features. Do not enable `LOCAL_HTTP` in production. Configure backups for both databases and original assets. `/health` is a process liveness probe. After deployment, validate both database views with a staff account. The demo uses only synthetic data when deployed with `RADAR_DEMO_ONLY=1`.

The analysis builder supports published staff data, private review for editors, saved personal analyses, source-row drill-down and monthly lines in addition to bar charts and heat maps. Corrections saved from Database 02 carry through to private analytics, and archived candidates are excluded from that analysis. Publishing still requires source approval.

When OpenAI and source-side rights are configured, an editor can explicitly submit approved audio or an MP4/WebM with a supported audio track via Data Studio. The service returns editable text for private review. Keep the approval checkbox disabled for restricted vendor material. `RADAR_OPENAI_TRANSCRIPTION_MODEL` overrides the default `gpt-transcribe`.

`RADAR_SKILL_ALIASES_JSON` accepts an optional JSON array of objects with `term`, `name`, `category` (Technical or Transversal) and optional `taxonomyId`. Use this to map organisation-approved synonyms and curated ESCO identifiers. Reimport to recalculate candidates against a new mapping.

## x28 MVP skeleton (`feature/mvp-skeleton`)

A first pipeline on the x28 test sample, kept beside the demo pages above without changing them. The plan is `docs/mvp-plan.md`; the tables and field rules are in `docs/data-model.md`; the ten metrics are defined in `docs/metrics.md`; `docs/demo.md` is a 15-minute walk-through.

**Setup.** In `.env.local` set `LOCAL_DATABASE=1`, `EDITOR_PASSWORD` and `SESSION_SECRET` as above. For AI steps add `OPENROUTER_API_KEY`; it stays in `.env.local` only. Put the x28 file in `vendor-data/x28/`, which Git ignores: x28 data is never committed. The local database (PGlite) serves one process at a time, so stop `npm run dev` before running a command below.

| Step | Command | What it does |
| --- | --- | --- |
| Reference data | `npm run taxonomy -- sync esco`, `sync catalogues`, `status` | ESCO occupations and skills in DE, FR, IT and EN (about 30 minutes), then our catalogues from `config/*.csv` |
| Load and clean | `npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD]` | Raw layer, personal data removed from texts, agencies, duplicates and flags; re-running adds nothing |
| Tag mapping | `npm run pipeline -- map x28 [--no-ai]`, `coverage`, `review x28 <file>` | x28 tags to ESCO and our catalogues; reviewed rows live in `config/x28-tag-map.csv` |
| AI enrichment | `npm run pipeline -- enrich x28 [--model M] [--limit N] [--no-apply]`, `models` | One answer per text through OpenRouter (no data retention), checked in code, cached; `models` compares models |
| Evaluation | `npm run evaluate` | Accuracy of the AI and of x28 against the spot check on `/review` |

Prefix each command with `LOCAL_DATABASE=1` when it is not already in `.env.local`. Pages for signed-in staff: `/quality` (reference data, runs, exclusions, mapping coverage, AI agreement, spot-check accuracy, open issues), `/review` (the spot check, editors only) and `/explorer` (the ten metrics with cross-filtering; the filter lives in the URL).
