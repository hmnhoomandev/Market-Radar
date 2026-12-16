# The data page, redesigned (plan)

Status: approved by the user on 2026-12-14; being built. All seven steps done on 2026-12-14. Mockup (private, example numbers):
https://claude.ai/artifact/9MYDreyRa9B2jJZsE1krTR

## What is wrong today

Measured on `/quality` with the real data: 2,186 px with everything closed, 9,668 px with the folds open, 17 tables, 10 folds.

1. **Five jobs on one page.** An overview, a load log, an upload form, a review queue and the technical documentation of
   the pipeline, one under the other. A reader cannot tell what the page is for.
2. **The numbers do not add up on screen.** 1,320 stored and 1,120 counted, but "Not IT" says 4. The page shows the
   intake gate of the last load, not why jobs are not counted: 174 not IT and 26 repeated postings.
3. **The same figures three times** (tiles, the Quality row, the x28 fold).
4. **"476 open issues" is not a to-do list.** 373 are disagreements between the source and the AI that a rule has already
   decided. About 104 can be acted on: 39 contradictions, 50 unmapped tags, 15 failed or missing AI answers.
5. **Out-of-date text.** "x28 test sample: 200 junior-filtered and 157 general postings" is still shown for 1,320 jobs.
6. **Zeros take the best places** ("Found in 2 sources 0", "To check 0").
7. **Age is hidden.** 138 of the 1,120 counted jobs were posted before 2026, the oldest in 2018; the page shows only a
   period "Dec 2018 – Dec 2026".

## Proposal (second version, after the user's remarks of 2026-12-14)

The user's goals for this page: know where the data comes from, load it again from those sources, add files and APIs
by hand, see how good it is. Only what serves these stays on the first screen.

| Tab | Holds |
|---|---|
| Sources (first) | One card per source with its main action ("Upload a new file", "Get postings"), an "Add data" card, the load history with each load's steps on demand |
| Quality | Stored → used, with the reasons; three questions (is the AI right, is it complete, how fresh); "Needs your attention"; the lists and the technical tables folded under "Details" |

**Add data, a file:** choose → check the columns → preview → load → read with AI (cost shown first). Formats: CSV and
TXT tables (there today, CSV), JSON and JSON Lines, Excel (XLSX and XLS; needs a library, chosen at that step).
x28 files are recognised and need no column matching; a session token at the top of such a file is never stored.

**Add data, an API (TechMap):** country, level (beginners or all), period → count (one request, shows what is left of
the month) → fetch → preview → load → read with AI.

Rules: every figure appears once; plain words; nothing is stored before "Load"; nothing costs money without showing
the amount first. Guests keep today's demo view.

## Steps

1. Data: stored → used with its reasons, age by month, the actionable counts (tests first).
2. The two tabs; Quality built as in the mockup, today's technical panels under "Details", out-of-date text removed.
3. Sources: the cards and the load history.
4. File connectors: JSON and JSON Lines (with column matching for unknown shapes), TXT, then Excel; x28 recognised.
5. The TechMap dialog (count, fetch, preview, load) on the code of `lib/sources/techmap/`.
6. "Read with AI" from the page, in the background, with the estimate first.
7. Check at 1366 and 390 px, keyboard, dark theme; tests, lint, docs. A local commit after each step.

*Claude, step 4:* Excel is read by a small reader of our own (`lib/sources/file/xlsx.ts`), without a library: `.xlsx` only, the
old `.xls` format is not read (save it as `.xlsx` or CSV).

*Claude, step 5:* the dialog asks for Switzerland only (the product is about the Swiss market and places are matched
to cantons), so the mockup's country choice is left out. The title words are the widest list that was counted. What is
left of the quota comes from RapidAPI's answer headers, which follow the subscription's cycle.

*Claude, step 7:* checked in a browser at 1366 and 390 px on a copy of the real database: no sideways scrolling, no page
errors, the Tab key reaches the tabs, cards, buttons and load history in order; 123 tests pass. The app has no dark
theme, so there was none to check. Not run for real: a TechMap request and an AI run from the page (both spend quota or
money); their code is covered by tests with a fake API.

Not in this plan: buttons that decide a duplicate or mark a rejected record as IT, and loading on a schedule.

**2026-12-16 (the user's remarks).** The Quality tab shows three things: the jobs in use, "Is the AI right?" with the check
button, and how complete the postings are. Problems, lists and calculations are folded under "Details". The count on the
tab and the freshness card are gone (the TechMap gap stands on the Sources tab). *Claude: the layout.*
