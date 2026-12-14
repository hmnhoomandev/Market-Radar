# The data page, redesigned (plan)

Status: proposed by Claude on 2026-12-14, waiting for the user's decision. Mockup (private, example numbers):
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

## Proposal

One page name in the sidebar, four tabs, each answering one question.

| Tab | Question | Holds |
|---|---|---|
| Overview | What are the market pages built on, can I trust it, is there something to do? | One bar from stored to counted; three trust figures (AI checked by hand, fields filled, how recent); "Needs your attention" with links; one line per source |
| Sources & loads | What came in, from where? | Sources (with TechMap's quota), "Add data", each load with its steps on demand |
| Review | What needs a person? | One list with filters: contradictions, tags, failed AI checks, possible duplicates, left out as not IT; the spot check |
| Method | How are the numbers made? | AI accuracy and models, disagreements already decided, tag mapping, catalogues and role families, pipeline runs |

Rules: every figure appears once; a figure that is zero is not shown as a tile; "needs attention" lists only what a
person can act on; technical tables are reachable but never on the first screen. Guests keep today's demo view.

## Steps

1. Data: one query for stored → counted with its reasons, age by month, and the actionable counts (tests first).
2. The four tabs as `/quality`, `/quality/sources`, `/quality/review`, `/quality/method`; Overview built as in the mockup.
3. Move today's panels into Sources, Review and Method; remove the duplicates and the out-of-date text.
4. Check at 1366 and 390 px, keyboard, dark theme; tests, lint, docs; local commit.

Not in this plan: buttons that decide a duplicate or mark a rejected record as IT (the database has the column, nothing
writes it yet). The Review tab lists them; deciding is a later step.
