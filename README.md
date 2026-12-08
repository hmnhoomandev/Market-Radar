# Market Radar for Powercoders

Swiss labour-market intelligence using one dataset per environment and two discovery paths. The public demo contains 1,000 synthetic postings, 90 in each of ten target role families and 100 across three other occupations. The initial snapshot covers June–November 2026. The baseline includes four posting languages, missing locations and multi-canton examples. There are **0 verified real postings**. Counts and real coverage by source, language, role and period remain empty until approved intake.

## Local startup

Use Node.js 22 or newer. Run `npm ci` and `npm run dev`, then open http://localhost:3000. The Data Studio path is `/studio`.

For editor workflows, copy `.env.example` to `.env.local`, set `LOCAL_DATABASE=1` and choose a private `EDITOR_PASSWORD`. Set `SESSION_SECRET` to a random value of at least 32 characters, for example with `openssl rand -hex 32`. Restart the app and sign in at `/studio`. Embedded PostgreSQL and private source files are stored under the ignored `.market-radar/` directory by default. Use `LOCAL_HTTP=1` only for a local production build served over loopback HTTP. For external PostgreSQL, provide `DATABASE_URL` and use a private persistent asset directory outside the public web root. The server applies the idempotent initial schema on first database use. Administrators can run the same schema through `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/001.sql`.

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` before releasing. The tests use synthetic fixtures and an isolated embedded PostgreSQL directory. For the Chrome end-to-end check, start an isolated loopback instance with empty `LOCAL_DATABASE_DIR` and `PRIVATE_ASSET_DIR`, then run `node scripts/browser-check.mjs` with `RADAR_TEST_URL`, `RADAR_TEST_EDITOR_PASSWORD`, and `RADAR_CHROME_PATH` if using an installed Chrome binary.

## Deployment

Build with `npm ci` and `npm run build`, then serve using `npm start` behind HTTPS. A shareable preview uses the default environment without credentials or database access. For a Vercel preview, import this repository into an eligible organisation project using the Next.js preset and omit editor, database and asset settings. Vercel Hobby is for personal, non-commercial use. An internal rollout requires an eligible host and separate, access-controlled infrastructure. See the [Vercel fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines).

`app/` contains pages and authorisation-checked server mutations. `lib/` contains analytics, mapping, and database operations. `db/001.sql` defines sources, imports, canonical postings, observations, revisions, editorial items, digest settings and delivery records. Keep raw vendor files outside Git, and use a private mounted filesystem for this version's asset library. Object storage and individual user accounts remain to be integrated.

## Requirements matrix

| Source | Requirement | Implementation | Verification status |
| --- | --- | --- | --- |
| Supplied specification | Market Overview, both discovery paths, filters and evidence | `/`, `/roles`, `/skills`, `/posting`, `/export` | Synthetic fixtures and analytics tests |
| Supplied specification | Digests | `/digests`, `lib/digests.ts` | Local preview, idempotent test recording and scheduler command. Live delivery unverified |
| Supplied specification | Employers, population statistics and regulation | `/employers`, `/policy` | Employer drill-down, manual editorial review and archive. SEM population and protection-status references available as editor drafts |
| Supplied specification | Sources and Data Studio | `/studio`, `lib/records.ts` | File mapping, corrections, archive, explicit publication, deduplication and source rights tested locally |
| Supplied specification | Document intake | `lib/imports.ts`, private document library | Originals retained privately. Optional local extractors configured separately. AI provider pending |
| x28 and Jobfile | Real postings and publication rights | Source catalogue and mapping templates | Vendor formats, access and commercial terms pending |
| Supporting materials | Project attachments, later Bettina notes, vendor correspondence | Confirmed decisions from supplied specification | Supporting materials unavailable in the initial workspace |

National counts count each canonical posting once. Canton counts can overlap. The demo snapshot assumes ads with missing closure dates remain active. Imports match an external identifier within a source when present, then title, employer and date across sources. A repost on a new date may remain separate. Imported values and editorial corrections are stored independently. Corrections remain in draft until published and survive reimports.

## Extending intake

Add a deterministic adapter to `parseFile` in `lib/imports.ts` that returns named cells and stable row or page references. Extend the multilingual aliases there or save a reusable mapping from the import preview. Authorised structured URLs can be refreshed manually. Scheduled network refresh, external AI processing, full ESCO mapping and bulk revision tooling are pending. The default deployment has no external assets, and the interface uses native scrolling and original CSS charts.

The accessible [hackaton](https://github.com/ivanslavinskyi/hackaton) and [market_radar](https://github.com/markandrewc/market_radar) prototypes show separate backend and frontend starting points. This repository documents a single startup path and shared definitions for both discovery views. The 3Alumni repository was unavailable via public browsing. Layout references included [Huehaus](https://huehaus.design/) and [Lofty Lab](https://craftwork.design/product/lofty-lab). No reference artwork is included.

For optional local extraction, set `PDFTOTEXT_PATH` to an installed Poppler `pdftotext` binary, `DOCX_TEXTUTIL_PATH` to macOS `/usr/bin/textutil`, and `TESSERACT_PATH` to an installed Tesseract binary with approved language packs. Set `OCR_LANGUAGES` to a Tesseract language expression such as `deu+fra+ita+eng`. Configure these only in the private editor environment. Extracted text is visible to editors alongside the original. Key-value text can enter the mapping workflow. Other readable documents remain available for manual review.

An administrator can enable manual structured-feed refreshes through `AUTHORIZED_FEED_ORIGINS`, a comma-separated list of exact trusted public HTTPS origins. Only list vendor origins approved for this use. Select **Authorised structured feed** in Data Studio and provide a URL ending in a supported file extension. Refresh creates a new review run with the existing mapping template. Redirects are rejected. Leave the setting empty on public previews.

Run `npm run digests:run` periodically using the deployment scheduler and a shared PostgreSQL database. The command records a local preview per completed week or month in the configured timezone. For a live synthetic test, securely configure `RESEND_API_KEY`, `DIGEST_FROM` using a verified sender, `DIGEST_APPROVED_RECIPIENT` and `DIGEST_BASE_URL`. The worker sends only to that configured address. Its status distinguishes provider acceptance from a local test. Run the worker in the same environment as the site so it can access digest settings.

The dashboard uses the original [Powercoders wordmark](https://powercoders.org/wp-content/uploads/2022/10/powercoders-logo-1.svg) from the organisation's website. Its burgundy accent informs the interface palette. The wordmark remains an unmodified local asset.
