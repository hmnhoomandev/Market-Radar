# Data Sources and Quality: a guided page and honest waiting

Plan of 2026-12-14. Mockup (clickable, private until shared): https://claude.ai/artifact/4gkgKTVCwdeHAkDzbgwF9T.
Status: approved with the review of 2026-12-14 (see §5 and §9); all steps of §7 done on 2026-12-15 (see §10).

## 1. What the user asked for

- Rename the page "Data" to "Data Sources and Quality".
- Loading data must be obvious without instructions: at each moment it is clear which button to press.
- Animation where it helps: steps, and a radar at work while data loads.
- Never look frozen: say what is happening and how long it usually takes, here and in AI Radar.

## 2. Why it is hard today

| Problem | Effect |
| --- | --- |
| Cards, forms, "Read with AI" and history are on one screen with several equal buttons. | No visible order. |
| "Fetch" spends every request the chosen dates need; only the dates limit it. | A trial is easy to overshoot. |
| While fetching, only the button text changes; the AI run shows a bare counter. | It looks stuck. |
| After Load, the next step (AI) is a small link in a notice. | Jobs stay unread and missing from the market pages. |

## 3. Design rules (UI/UX)

1. **One primary button per screen.** Other choices are quiet text links.
2. **The page says what is next.** The top of the page holds one "Your next step", chosen from the state, first match:
   a load is running → watch it; fetched postings wait → load them; texts are unread → read them; a source nobody has checked →
   check it (*Claude*, in place of "items need a look"); otherwise → add data.
3. **One step at a time.** Adding data hides the cards and the history: Source → What → Download → Load → AI reading,
   with finished steps ticked. A file upload uses the same frame: Source → File → Check → Load → AI reading.
4. **Before every press:** what will happen, what it costs, how long it takes.
5. **Filled in already.** The dates default to what is not loaded yet; the level to beginners.
6. **A trial is a button:** "Try 30 postings first (3 requests)", and a bar shows what a download leaves of the quota.
7. **Every dead end has one way out:** an error says what was kept and offers "Try again" or "Continue".

## 4. Waiting

One component for every long action: a radar sweep on a white card in the project colours (decided by the user), a title, one plain sentence, a progress bar when the total is
known, "N s so far · about M left", and "you may leave this page".

| Action | Total known | First estimate (measured on 2026-12-14) |
| --- | --- | --- |
| Count | no | about 3 s |
| Download from TechMap | yes, requests | 2.4 s a request (78 requests in 185 s) |
| Read a file, load | yes, rows | a few seconds |
| AI reading | yes, texts | 1.3 s a text (720 texts in 16 min) |
| AI Radar answer | phases | to be measured before it is shown |

Estimates come from earlier finished tasks of the same kind; the constants above only serve until there is one. Past
one and a half times the estimate the text changes to "taking longer than usual, still working". With no sign of life
for 60 s it says that it stopped, never an endless animation.

AI Radar: the engine already sends status messages (`lib/radar/engine.ts`). They become a list of phases with ticks,
with a timer and Stop.

## 5. The Quality tab

The page keeps two tabs, Sources and Quality (decided by the user). Quality follows the same rules: one next step, one
primary button.

- **Next step:** what a person should check now, for example the postings of a source nobody has checked yet.
- **Three answers** in words and numbers: is the AI right, complete, fresh.
- **Look for yourself**, with a source filter:
  - *Random*: a fair sample, and the only thing the score counts. The person picks the value first and sees the AI's
    answer after, so the answer cannot lead the person. There is no "Everything is right" here.
  - *Doubtful*: the AI and the source disagree, a value contradicts another, or an answer failed a check. The model
    reports no confidence, so these signals stand in for doubt. Values are shown, with "Everything is right" for the
    quick case. These checks find errors and do not count in the score (*Claude*).
  - *Search*: one posting by title or company; checked like a doubtful one.
- **One posting at a time:** the text with the AI's quote highlighted beside the six single values the AI reads (IT
  job, role family, entry level, years of experience, education, remote). Skills and languages sit under "Skills and
  languages", where a wrong item is marked. The canton comes from the source, so it is not asked.
- **A correction counts.** "Wrong" asks for the right value and stores it as a manual value, which already wins over AI
  and source (`lib/pipeline/resolve.ts`). Only the single values can be corrected; a wrong skill is counted only.
- **The score** reads as "27 of 30 values" until 20 postings are checked, then as a percentage, with the weakest field
  beside it. The 20 postings of the first, stratified spot check are reported separately (*Claude*).

Data: `radar_spot_checks` gets the sampling mode (migration `db/016_check_mode.sql`). The existing `/review` page
becomes this card view; its address leads to the Quality tab.

## 6. Architecture

- **Long work leaves the request.** Fetching, loading and reading run with `after()` in the server process, as the AI
  run does now. The click answers at once.
- **Progress is data.** Migration `db/014_tasks.sql`: `radar_tasks` (kind, phase, done, total, status, started_at,
  updated_at, finished_at, result, error), at most one running task per kind. The work updates the row after each page
  or text.
- **The page asks for it.** An editor-only route returns the row; a client component polls every second, then loads the
  next step. No web sockets: one editor, one server.
- **Restart-safe.** A running row not updated for 60 s counts as stopped. Fetched pages are already kept in
  `vendor-data/techmap/` and as an upload, so "Continue" spends no request twice. AI answers are stored per text.
- **Unchanged:** the job tables, the cost checks, the quota guard, who may load.
- **Front end:** server components as now; CSS and SVG animation only, no new library. All motion stops with
  `prefers-reduced-motion`; progress is announced to screen readers; 390 px width works.
- Before coding: read the guides for `after()`, route handlers and forms in `node_modules/next/dist/docs/`.

## 7. Steps

Each ends with lint, types, tests, build and a local commit.

1. Rename the page and the menu entry.
2. "Your next step", one primary button per screen, "How it works" on the page.
3. The step-by-step flow: source, dates, budget bar, trial download, check with the load funnel, load, AI reading,
   done. The TechMap card says which dates are missing and when the quota starts again.
4. `radar_tasks`, background work and the progress route, with tests for stopped and repeated runs.
5. The waiting component on count, download, file, load and AI reading; the browser tab title says when it is done.
6. AI Radar: phases, timer, usual time.
7. Beginners-only downloads are marked and left out of the beginner share and of period comparisons (§9).
8. Quality tab: next step, three answers, the choice of postings.
9. The one-posting check with corrections, the sampling mode and the result screen; tests for the accuracy and for
   a correction reaching the market pages.
10. Walk through both flows in a browser on a copy of the database (laptop, phone, keyboard, reduced motion), with a
    fake TechMap and a fake model, so that no quota or money is spent.

Done when: someone who has not seen the page loads a file and reads it with AI without any explanation.

## 8. Not in this plan

Old `.xls` files, a queue for several editors, undoing a load, scheduled loads, exporting a quality report.

## 9. Decisions of the review (2026-12-14)

TechMap was fetched for beginners only and mixed with the x28 sample, where most postings are not for beginners. A
share of beginner jobs over both, or a comparison of two periods, then describes what was downloaded rather than the
market. A job is marked as `beginners_only` when every load that saw it asked for beginners; such jobs stay in lists and
counts but are left out of the beginner share, its change and the rising and falling skills, and the pages say how many.
The mark is set for jobs already stored.

Also from the review: the pulsing button stops after a few seconds; no radar for actions under 2 s.

## 10. As built (2026-12-15)

- Migrations: `db/014_tasks.sql`, `db/015_beginners_only.sql`, `db/016_check_mode.sql`.
- A value that still differs from the AI's when a check is saved is stored as a manual value, also in a random check,
  so checking changes what the market pages show. "Not stated" can be chosen and is stored as such (*Claude*).
- The floating AI Radar button is hidden on a step of adding data, in a check and on its result: it covered the main
  button (*Claude*).
- Walked through in Chrome on a copy of the database with a stand-in for TechMap and the model: TechMap download, load
  and AI reading, a file upload, the three kinds of check, AI Radar while it waits, 390 px width, the keyboard in a
  random check, reduced motion. Not tried: the real services, and the browser tab title of a finished task in a
  background tab.
