# Market Radar: demo script

About 12 minutes, on a local copy. The story: the same pages work for everyone; guests see invented data, staff see the real x28 sample, and every number opens the postings behind it.

Numbers below are from the demo data (900 invented postings, as of 9 Dec 2026) and from the x28 test sample (357 postings, as of 1 Dec 2026).

## Before the demo

- `.env.local` has `LOCAL_DATABASE=1`, an `EDITOR_PASSWORD` and a `SESSION_SECRET`. The AI key is not needed: the demo uses stored answers.
- Stop any other `next dev` or pipeline command: the local database serves one process at a time.
- Run `npm run dev`. Open http://localhost:3000 in a private window (the guest) and in a normal window where you sign in at `/signin` with the editor password and an empty e-mail (staff).
- Optional: `npm run demo` rebuilds the demo data to the same 900 postings.

## 1. The guest sees demo data (3 min)

- The yellow strip at the top: **Demo data**, invented postings, with a link to sign in. Every page has it.
- **Overview**: the key figures, then panels titled as questions. Click **ZH** on the canton map: the whole page filters (274 jobs). Switch on **Open to beginners only**. Each filter appears as a chip; ✕ removes it.
- **Show these jobs →** opens the same selection as a list.

## 2. From a number to the postings (3 min)

- **Builder** → quick question **Which roles, in which canton?**: a heat map. Hover **Software Developer × Zürich** (40 jobs, 30% of the role's jobs) and click it: the job list shows exactly 40 jobs.
- **How does demand per role change?**: the 4 largest role families per month. The line labels sit at the ends; the table below holds the same numbers.
- **Download CSV** and **Copy link**: the link holds the whole question, so it can be shared.

## 3. One posting, and where each value comes from (2 min)

- In **Jobs**, the selected posting sits beside the list. Each value carries its origin (**AI**, **x28**, **x28 + AI agree**, **Rule**) and the words in the posting that back it. Hover a skill or a language for its quote.
- **Also counted under** names the broader skills a tool implies (Docker → Containers & orchestration), which is why a job counts in a category.
- The posting text itself is never shown, only these quotes.

## 4. Staff see the real market (2 min)

- Switch to the signed-in window: the strip turns green, **Real data**: x28 sample, 286 IT postings, as of 1 Dec 2026. The pages and charts are the same.
- Open a posting: staff also get **Open original ↗**. Look for a value where x28 and the AI disagree: the note says what x28 said and that the AI's reading is used.
- Say clearly: the x28 file is a test sample (200 junior-filtered and 157 general postings), so its shares describe the sample, not the Swiss market.

## 5. How far to trust it (2 min)

- **Quality** opens with five numbers: 357 loaded, 286 counted (62 not IT, 9 duplicates), 81% of x28 tag uses mapped to ESCO or our catalogue, AI right on 90% of 120 checked values (x28: 67% on the 3 fields it gives), 173 open issues.
- Say clearly: Claude did the spot check on the user's behalf, so these accuracy figures are a first reading, not an independent check.
- Open **Open issues** → **Latest issues**: each links to its posting, including jobs the AI moved out of IT, which show why they are not counted.
- **Check postings** leads to the spot check, where people label 20 postings to measure the AI and x28.

## 6. Next (1 min)

- Parked, to come back on this data model: e-mail digests, people and policy (BFS, SEM), file intake with OCR and transcription, saved reports.
- The new data source becomes a second adapter in `lib/sources/`, beside x28 and the demo.
- Open questions for x28: history, seniority for all postings, and the licence terms for AI processing and display (`docs/mvp-plan.md` §12).
- Open questions for Human are in `docs/changes-from-main.md`.

## If something goes wrong

- "Demo data unavailable" for guests: stop the server, run `npm run demo`, start the server again.
- "Storage unavailable" for staff: check `LOCAL_DATABASE=1` in `.env.local`.
- A page hangs on start: another process holds the local database. Stop it and restart `npm run dev`.
