# Architecture

Market Radar is one Next.js 16 app (App Router, server components) on PostgreSQL. Data moves in one direction: a source adapter loads postings, the pipeline cleans, maps and checks them, and the pages read metrics from the result. The tables and field rules are in `docs/data-model.md`, the metrics in `docs/metrics.md`.

## Data flow

```
x28 file ─┐                                              ┌─ Overview  /
          ├─ lib/sources ─ lib/pipeline ─ star schema ───┼─ Builder   /builder
demo gen ─┘   (adapter)    load · map ·   (db/003)       ├─ Jobs      /jobs, /jobs/[id]
                           enrich · resolve              └─ Quality   /quality, /review (staff)
                    ▲              ▲
          lib/taxonomy (ESCO,   lib/ai (OpenRouter,
          our catalogues)       data_collection: deny)
```

1. **Reference data** (`lib/taxonomy`, `db/002_reference.sql`): ESCO occupations and skills in DE, FR, IT and EN, plus our catalogues in `config/*.csv`: role families, technology skills and tools, soft skills, aliases.
2. **Load** (`lib/sources/x28`, `lib/pipeline/load.ts`): the raw payload is kept, personal data is stripped from the text, and the rules in `lib/pipeline/rules/` mark agencies, duplicates, locations and flags. Loading the same file again adds nothing.
3. **Map** (`lib/pipeline/mapping.ts`): x28 tags become ESCO or catalogue concepts. Reviewed rows in `config/x28-tag-map.csv` come first, then exact and alias matches, then the AI's choice among local candidates.
4. **Enrich** (`lib/pipeline/enrich.ts`, `lib/ai`): each distinct text goes once to the model. Code checks every answer: each value needs a quote found in the text, and ids must exist. Answers are cached by text, model and prompt version.
5. **Resolve** (`lib/pipeline/resolve.ts`): every field keeps its x28 value, its AI value and a manual value; one rule per field picks the value the metrics use and records where it came from. The AI wins `is_it` and `role_family` conflicts, and each conflict is still recorded as an issue.
6. **Metrics** (`lib/metrics`): every page reads the view `radar_universe` (IT jobs, not deleted, not duplicates) through one filter.

## Two databases

| Database | Local | Production | Who sees it |
|---|---|---|---|
| Real | `.market-radar/postgres` | `DATABASE_URL` | signed-in staff |
| Guests | `.market-radar/postgres-demo` | `DEMO_DATABASE_URL` | guests |

Both use the same schema. `lib/data/dataset.ts` picks one per request from the session alone, so no URL parameter can show a guest the staff data (R3). The guests' database holds a copy of the Headcount Labs jobs, the one source whose licence (ODbL) lets us show it: `lib/data/public-copy.ts` makes it from the real database on a guest request and checks for changes at most once a minute. The copy has no posting text, title, link or quote and nothing of x28 or TechMap, so no page, filter list or AI answer for a guest can give them away. Every page names the source to guests.

Job lists, single postings, the CSV of jobs and every link to them are for signed-in staff; guests get the figures only.

While there is nothing to copy (a fresh install, `RADAR_DEMO_ONLY=1`), guests see demo postings generated from hand-written distributions and fictional employers (`lib/sources/demo`); `npm run demo` rebuilds them.

Locally both are PGlite (embedded PostgreSQL), which serves one process per directory: stop `npm run dev` before running a pipeline command. `lib/data/db.ts` applies every `db/NNN*.sql` file on start; each file is idempotent. PGlite has no autovacuum, so the ingest, the mapping, the enrichment and the demo build refresh the planner statistics (`ANALYZE`) when they finish, and a database that has jobs but no statistics gets them when it opens. Without them the queries took several times longer (the guest Overview 3–5 s instead of under 1 s).

## One filter, three views

The filter lives in the URL (`lib/metrics/filter.ts`): period, cantons, role families, occupations, skills, languages, employers, experience, education and four switches (open to beginners, for our learners, direct employers, hide stale). Every page reads it the same way, so links carry it from page to page:

- **Overview** (`app/(market)/page.tsx`, `lib/metrics/index.ts`, `lib/metrics/insights.ts`): four key figures with their change, three insight cards and nine panels; a click on a bar adds a filter.
- **Builder** (`lib/metrics/builder.ts`): counts by one or two dimensions, as bars, stacked bars, heat map, profile (radar chart), map, trend or table. Each group turns back into a filter (`groupFilter`), so every bar, cell and point opens its jobs.
- **Jobs** (`lib/metrics/jobs.ts`, `lib/metrics/highlight.ts`): the matching postings, 25 per page, and one posting with the origin of each value and its text, where the quotes behind the values are marked.

A count on any page and the length of the job list for the same filter are equal; `tests/jobs.test.ts` and `tests/builder.test.ts` check this.

The **Brief** (`app/(market)/brief/`, `lib/metrics/brief.ts`) puts one month of the same filter on one sheet for coaches, from the Overview's and the Builder's metrics; it prints alone (print rules in `app/style.css`) and copies as plain text.

## Team pages

Two staff pages keep the team's own records in the real database; guests never see them: nothing of these tables is copied for them (R3). Every migration still runs on both databases, so the guests' one holds the empty tables.

- **Saved reports** (`app/(data)/reports/`, `lib/reports.ts`, `db/004_reports.sql`): a named Overview or Builder address. Every signed-in staff member sees all of them; the author or an editor renames or deletes one.
- **People & policy** (`app/(data)/policy/`, `lib/context.ts`, `db/005_context.sql`): official population statistics and rule changes. Each record needs an HTTPS reference on admin.ch or ch.ch; a statistic also needs a population, a unit, a number and a disclosure check, and fewer than 5 people show as suppressed. Editors save a draft for review and publish it after confirming it matches its source; staff see what is published. This follows Human's editorial model on `main` (`lib/editorial.ts`).

## AI Radar

A chat that answers questions about the market from the same data (docs/insights-plan.md, phase C; its own page and voice: docs/radar-plan.md):

- **The page** (`app/radar/`) has the chat, a mode menu and the settings (kept in the browser). Only the message list scrolls, never the page, so on a phone the stage above the chat stays in view. The button on every page (`app/components/radar-launcher.tsx`) opens it with `?from=<that page>`; the page's filter is what "here" means, shown as a chip the user can remove. It sends the question, the last 8 turns and that address, and shows what comes back as it arrives.
- **The route** (`app/api/radar/route.ts`) checks the request and, for guests, the limits (20 questions per visitor per hour, 300 per day for all guests; counted in memory; signed-in staff have no limit). It picks the data from the session like every page, so guests get answers from the public copy, and their figures link to no jobs.
- **The loop** (`lib/radar/engine.ts`) gives the model six tools (`lib/radar/tools.ts`):
  - find values by name;
  - key figures;
  - counts by any Builder dimension, with an optional split;
  - a monthly trend;
  - what to learn;
  - rising and falling.

  Each tool reads `lib/metrics` with the shared filter and returns counts for the model and a figure for the panel. The model answers from those results, after at most 6 rounds of tools. Every number of the answer must appear in a tool result (`lib/radar/check.ts`): otherwise the text is taken back and the model gets one round to correct it, and a number still not found is named in a line under the answer (docs/radar-eval.md). The answer is written in the language of the question: `lib/radar/language.ts` guesses it from the letters (Russian, Ukrainian, Arabic, Persian) or from common words (German, French, Italian, English), and when the guess is clear the system prompt names it, because a question about Swiss data otherwise sometimes got an English answer. When the guess is unclear the model decides alone.
- **Shown answers and follow-ups** (`lib/radar/script.ts`, docs/radar-plan.md E7): in Tour and Grains the model also has a `present` tool and answers with a script of up to 6 steps. Each step is one sentence, the id of a figure of this answer to show, and up to 4 cues (a word of the sentence and a row of the figure). Where the model gave no cue, one is added for a row whose name or own number stands in the sentence. The script is checked like a text answer and more: numbers from the tool results only, figures that exist, cue words in their sentence. A failed script gets one retry, then the answer is written as text. In Chat the answer's last line holds the follow-up questions (`>> …`); the server splits it off, and the page shows the questions as buttons under the last answer.
- **Model:** OpenRouter with `data_collection: deny`. The model is `RADAR_MODEL`, by default `anthropic/claude-haiku-5.5`. The route streams progress, figures and the answer as lines of JSON. The answer's text streams too (`delta`); text the model writes before it calls tools is dropped again (`reset`), and the final `answer` replaces the pieces. A streamed request is retried only until its first text; one that sends nothing for 25 s is given up and retried. The log says how long each answer took and why a request was sent again.
- **Tour** (`app/radar/stage.tsx`, `lib/radar/tour.ts`, docs/radar-plan.md E11): to the left of the chat, a frame shows the page each figure names in its `view`: the Builder with the same question (cantons on its map), or the Overview's key figures, "What to learn" card or rising and falling panel, always with the answer's filter. The frame loads the page with `?embed=1`; `proxy.ts` turns that into a header, and the layout then draws the page without the menu and the AI Radar button. Pages mark what can be shown with `data-radar` (a panel) and `data-radar-row` (a bar, canton, card, heat-map row or column). While the answer is spoken, each step's page shows with its panel in a spotlight, and each cue lights its row from its word until the next named row or the end of the sentence (docs/radar-refine-plan.md F6, F7); a hidden row is opened and the lit one scrolled fully into view. Without a voice the same runs at a reading pace. The pages of an answer load ahead, at most five. "Tell me about this selection" asks about the page the user came from, in the browser's language.
- **Grains** (`app/radar/grain-stage.tsx`, `app/radar/_grains/`, `lib/radar/grains.ts`, `lib/radar/grain-data.ts`, docs/radar-plan.md E10): to the left of the chat, a canvas shows one grain per job of the figure each step names. Each figure says where its jobs are (`/api/radar/grains` with the figure's filter and scene); the route reads them with the same SQL as the figure's metric and sends each job's title, its place in the scene, its side and the figure rows it counts under. Scenes (docs/radar-refine-plan.md F8, F9): one cloud (key figures); the map, where each canton's jobs fill its shape; horizontal bars built of grains for the other groups and for what to learn (a job with several values has a grain in each of its bars, and the stage says so); months as columns; and for rising and falling two bars per skill, whose length is the share of the period and thickness the size of the period. A cue lights its row's grains, and the numbers on the canvas are counted from the grains; `tests/grains.test.ts` checks they equal the tools' numbers. Grains keep their job between steps, so a step moves the same grains. The engine is HackPowercoder's grain world, adapted (arcs, calm easing, camera, labels that do not overlap). The tip shows a job's title; a click opens the job.
- **Chat** (`app/radar/figure-stage.tsx`): the figures of the answer stand to the left of the chat as soon as the data is read; the chat itself holds text only.
- **Voice** (`lib/voice/elevenlabs.ts`, `lib/radar/speech.ts`, `lib/radar/voice.ts`), when `ELEVENLABS_API_KEY` is set:
  - a spoken question is dictated live (`lib/voice/realtime.ts`, `app/radar/_voice/microphone.ts`, docs/radar-refine-plan.md F1, F2): the browser gets a single-use token from `/api/radar/transcribe/token` and sends the sound to ElevenLabs realtime speech-to-text (`scribe_v3_live`) itself, so the text appears in the input while the user speaks (at most 30 s) and stays there until the user sends it. The key stays on the server, and neither sound nor text passes it. Guests have the same limits as for questions, counted apart, so a question asked by voice counts once;
  - with "Speak the answers" on, the route speaks the finished answer with one ElevenLabs call (`eleven_v4_turbo`, `/with-timestamps`) and sends the MP3 and the start and end of each word as a last `speech` event. Only the server's own answer is spoken; the browser cannot send text to be read. A stopped answer is not spoken;
  - `speechPlan` turns the answer into what is spoken (no markup, a pause after each line, at most about 1,800 characters in whole lines) and keeps each word's place in the text, so the page highlights the word being said;
  - the settings offer six voices (`lib/voice/voices.ts`, three female and three male), each with a short sample in `public/voices/` made once by `npm run voice-samples`. The request names the voice by its key, and the server accepts only keys from the list; without one it uses `ELEVENLABS_VOICE_ID`;
  - guests share a daily budget of spoken characters (`RADAR_VOICE_DAILY_CHARACTERS`, 10,000 by default); after that the answers stay in text. Staff are not counted.

## Code layout

```
app/
  (market)/     Overview (with the canton map), builder/, jobs/, brief/: pages for everyone, with the data badge
  (data)/       quality/, review/, reports/, policy/: staff pages
  components/   sidebar shell, page head, panel, ranked bars, ⓘ tips, filter chips, data badge, source line, small client controls
  style.css     design tokens and the shared parts; each page adds its own module CSS
  radar/        the AI Radar page: the chat, the stages of the three modes and the microphone
  api/radar/    the AI Radar route, speech to text, and the jobs of a figure as grains
  signin/, settings/
lib/
  auth/         sessions and staff accounts
  data/         database connections and the real/demo choice
  sources/      one adapter per source: x28/, demo/
  pipeline/     load, map, enrich, resolve, review, status; source-independent
  taxonomy/     ESCO sync, our catalogues, lookup
  ai/           OpenRouter client, tag mapping and enrichment prompts, answer checks
  metrics/      filter, Overview metrics, key figures and insights, Builder, job lists, quote marks, the brief
  reports.ts    saved reports
  context.ts    People & policy: reference and statistic rules, the review workflow
  radar/        AI Radar: the tools over the metrics, the loop, the limits, the script check, the Tour's frames, the grains, what is spoken
  embed.ts      `?embed=1`: a page drawn for the Tour's frame
  voice/        the ElevenLabs client: speech to text and text to speech
  geo/          canton shapes for the map, generated by scripts/canton-map.ts
  domain/       ids, vocabulary, types
proxy.ts        turns `?embed=1` into a header the layout reads
db/             001 staff accounts, 002 reference data, 003 pipeline and star schema, 004 saved reports, 005 People & policy
config/         our catalogues and reviewed mappings (CSV)
```

## Design

The look follows `docs/redesign-plan.md` (variant B): Inter, served by the app itself; white cards on a light grey page; brand red only for data and for what is selected. Explanations sit behind an ⓘ and each chart keeps one source line. Settings of a panel (hard or soft skills, German level, 3 or 6 months) live in the URL like the filter.

The canton map draws generalized 2026 boundaries from BFS GEOSTAT, through the `swiss-maps` package 4.7.0. `scripts/canton-map.ts` turns them into SVG paths in `lib/geo/cantons.json`; the map's source line carries the attribution. The licence allows non-commercial use with attribution; whether that covers this use is to confirm (redesign plan V5).

## Privacy

- x28 data never goes into Git: the files live in `vendor-data/x28/`, which Git ignores, and tests use generated fixtures.
- The posting text (`text_clean`) is stored without e-mail addresses and phone numbers. The posting page shows it with the quotes that back each value marked; real postings reach signed-in staff only, and the text never goes into a CSV.
- AI calls go through OpenRouter with `data_collection: deny`. The key lives only in `.env.local`.
- AI Radar sends the question, the last turns and aggregated results (labels, counts, employer names) to the model, never posting texts or job titles; a test checks this. The server log keeps tokens and cost, not the question.
- AI Radar's voice sends the sound of a spoken question (straight from the browser) and the answer's text to ElevenLabs. ElevenLabs keeps them by its own rules (zero retention is for its enterprise customers only); the page says so in the microphone's tooltip and in the settings. Neither the recording nor the audio is stored by the app or logged; the log keeps the number of characters spoken.

## Checks

`npm run lint`, `npm run typecheck`, `npm test` and `npm run build` run before every commit. The tests use small generated databases in temporary folders, never x28 data.
