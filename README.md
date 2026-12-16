# Market Radar for Powercoders

Market Radar shows the Swiss IT job market: where the jobs are, which roles and skills employers ask for, which languages they need and how open they are to beginners. Signed-in Powercoders staff see real data, an x28 sample of Swiss job postings that we clean, map to ESCO and check with AI. Guests see the same charts for the public Headcount Labs postings only (ODbL 1.0), without job lists.

This branch (`feature/ai-radar`) gives AI Radar its own page with three modes and a voice; what it changes is in `docs/ai-radar-for-human.md`. The rebuild around one data model before it (`feature/restructure`, merged into `main`) is described in `docs/changes-from-main.md`.

## Pages

| Page | Who | What it shows |
| --- | --- | --- |
| `/` Overview | everyone | Key figures with their change, insight cards for the team, a canton map and panels that filter each other; the filter lives in the URL |
| `/builder` | everyone | Your own question: one or two dimensions as bars, stacked bars, heat map, profile, map, trend or table; every group opens its jobs |
| `/jobs` | staff | The postings behind any number, 25 per page, with CSV; `/jobs/[id]` shows where each value comes from and the text with its quotes marked |
| `/brief` | everyone | Market Pulse: recent demand and policy headlines, plus the printable monthly coaching sheet |
| `/reports` | everyone | Saved Overview and Builder views. Demo reports stay in the visitor’s browser. Staff reports are shared with the team. |
| `/policy` | everyone | Official headlines, source directory for 26 cantons, population statistics and regulations. Staff editors manage reviewed records. |
| `/quality` | everyone | Data Sources and Quality: the sources, adding files (JSON, CSV, TXT, XLSX) TechMap or Headcount Labs postings, the AI step, and how far to trust the result; guests see public checks only |
| `/review` | editors | Opens the Quality tab, where people check postings by eye to measure the AI and x28 |
| `/radar` | everyone | AI Radar: questions in any language, typed or dictated (the text appears while you speak), answered from the same data and read aloud. The chat is on the right, what it talks about on the left. Three modes: **Tour** shows the site's own pages and lights what the answer names; **Grains** tells the answer with one grain per job, as bars or on the map of the cantons; **Chat** answers in text with the charts beside it. A button on every page opens it with that page's filter as "here". It appears when `OPENROUTER_API_KEY` is set; the voice when `ELEVENLABS_API_KEY` is set too |
| `/settings` | everyone | Account, the data you see and the menu |
| `/signin` | staff environments | Staff sign-in when configured |

## Local startup

Use Node.js 22 or newer. Run `npm ci`, copy `.env.example` to `.env.local` and set:

- `LOCAL_DATABASE=1` for the embedded PostgreSQL (PGlite) under `.market-radar/`, which Git ignores;
- `EDITOR_PASSWORD` for the local editor, who signs in with the login `admin`;
- `SESSION_SECRET`, a random value of at least 32 characters, for example from `openssl rand -hex 32`;
- `OPENROUTER_API_KEY` for the AI steps and for AI Radar. It stays in `.env.local` and is never committed. `RADAR_MODEL`, `RADAR_HOURLY_LIMIT` and `RADAR_DAILY_LIMIT` tune AI Radar (`.env.example`);
- `ELEVENLABS_API_KEY` for AI Radar's voice, also only in `.env.local`. `ELEVENLABS_VOICE_ID` (the default voice; visitors can pick another in the settings), `ELEVENLABS_MODEL` and `RADAR_VOICE_DAILY_CHARACTERS` tune it. `npm run voice-samples` remakes the voice samples in `public/voices/` (six short ElevenLabs calls).

Then run `npm run dev` and open http://localhost:3000.

Guests read a second database, `.market-radar/postgres-demo` (or `DEMO_DATABASE_URL`), which holds a copy of the Headcount Labs jobs without their texts, titles and links (`docs/architecture.md`). While there are none, it holds demo data that fills itself on the first guest visit; `npm run demo [-- --as-of YYYY-MM-DD] [--jobs N] [--seed N]` rebuilds it. Those postings are generated from hand-written distributions in `lib/sources/demo/profiles.ts` with fictional employers.

The embedded database serves one process at a time, so stop `npm run dev` before you run a command below.

## Data pipeline

Put the x28 file in `vendor-data/x28/`, which Git ignores. x28 data is never committed; tests use synthetic fixtures only.

| Step | Command | What it does |
| --- | --- | --- |
| Reference data | `npm run taxonomy -- sync esco`, `sync catalogues`, `status` | ESCO occupations and skills in DE, FR, IT and EN (about 30 minutes), then our catalogues from `config/*.csv` |
| Load and clean | `npm run pipeline -- ingest x28 <file> [--as-of YYYY-MM-DD]` | Raw layer, personal data removed from texts, agencies, duplicates and flags; re-running adds nothing |
| Tag mapping | `npm run pipeline -- map x28 [--no-ai]`, `coverage`, `review x28 <file>` | x28 tags to ESCO and our catalogues; reviewed rows live in `config/x28-tag-map.csv` |
| AI enrichment | `npm run pipeline -- enrich x28 [--model M] [--limit N] [--no-apply]`, `models` | One answer per text through OpenRouter (no data retention), checked in code, cached |
| Evaluation | `npm run evaluate` | Accuracy of the AI and of x28 against the checks made on the Quality tab |

The tables and field rules are in `docs/data-model.md`, and the metrics are defined in `docs/metrics.md`.

## Staff accounts

Shared PostgreSQL deployments use individual staff accounts. Create one with `npm run staff -- set <email> <viewer|editor>` and pass the password on stdin, not as an argument. Use `npm run staff -- disable <email>` to revoke access.

## Docs

| File | What it covers |
| --- | --- |
| `docs/architecture.md` | Data flow, the two databases, the shared filter, code layout, design, privacy |
| `docs/demo.md` | A 20-minute demo script |
| `docs/ai-radar-for-human.md` | What `feature/ai-radar` changes in AI Radar, its settings, the decisions Claude took and open questions |
| `docs/changes-from-main.md` | What `feature/restructure` changed compared with the earlier `main`, and open questions |
| `docs/data-model.md` | Tables, field rules and how x28, AI and manual values resolve |
| `docs/metrics.md` | Exact definitions of the dashboard metrics |
| `docs/restructure-plan.md` | The plan behind this branch, its decisions and steps |
| `docs/redesign-plan.md` | The redesign: review findings, design decisions, steps and the later phases |
| `docs/insights-plan.md` | After the redesign: insight cards, filters, Builder views, posting text, the AI Radar chat, then Human's features (saved reports, the brief, People & policy) |
| `docs/radar-plan.md` | AI Radar on its own page: modes, voice, answer quality, Tour and Grains |
| `docs/radar-refine-plan.md` | AI Radar after the user first tried it: live dictation, the layout, whole numbers, highlights in Tour, bars and canton map in Grains |
| `docs/data-pipeline-plan.md` | How data from several sources (x28 in two formats, CSV, TechMap, KOF) is read, checked against what we already have, filtered to IT, read by the AI and loaded: the design, the decisions and the steps |
| `docs/headcountlabs-plan.md` | Headcount Labs as a third source: download, loading in portions, employers left out, level and source filters. Job data: [Headcount Labs](https://headcountlabs.com), ODbL 1.0 |
| `docs/radar-eval.md` | How AI Radar's answers are checked (`npm run radar-eval`), the results, and the model choice |
| `docs/mvp-plan.md` | The earlier MVP plan, kept for its history and open questions |

## Checks and deployment

Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` before every commit. The `Dockerfile` builds the app without local files or secrets, and `compose.production.yml` starts it on the host's loopback interface. Set `DATABASE_URL` and a high-entropy `SESSION_SECRET` in the private environment file, and never set `LOCAL_HTTP` in production. `/health` is a liveness probe.

[Policy Watch and Market Pulse setup](docs/policy-market-pulse.md) covers the source adapters, daily schedule and email configuration.

### Public hosting without a staff database

Run `node --env-file=.env.local --import tsx scripts/public-snapshot.ts` after loading and classifying Headcount Labs jobs, with the local server stopped. Review the redacted export in `config/headcount-public.json.gz` before publishing it. It contains the public sample and reference catalogues. Job titles, posting texts, URLs and evidence are removed. The sample is a dated extract from [Headcount Labs](https://headcountlabs.com/) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Set `RADAR_DEMO_ONLY=1` and `RADAR_PUBLIC_SNAPSHOT=1` on the public host. Set `LOCAL_DEMO_DATABASE_DIR` to a writable directory dedicated to this app. The sample refreshes on redeploy after a new export. Staff access stays disabled. Guest AI limits apply per server process.

### Online staff access

For shared staff accounts set `DATABASE_URL` and a private `SESSION_SECRET` of at least 32 characters, with `RADAR_DEMO_ONLY=0`. Leave `LOCAL_DATABASE`, `EDITOR_PASSWORD` and `LOCAL_HTTP` unset on the host. Staff sign in at `/signin` with their username (admin or staff email) and password. Use `RADAR_PUBLIC_SNAPSHOT=1` to keep guests on the reviewed public release while staff work with the shared database. Rebuild the snapshot to publish a new sample.
