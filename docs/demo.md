# Market Radar: demo script

About 12 minutes, on a local copy. The story: the same pages work for everyone; guests see invented data, staff see the real x28 sample, and every number opens the postings behind it.

Numbers below are from the demo data (900 invented postings, as of 9 Dec 2026) and from the x28 test sample (357 postings, as of 1 Dec 2026).

## Before the demo

- `.env.local` has `LOCAL_DATABASE=1`, an `EDITOR_PASSWORD` and a `SESSION_SECRET`. The AI key is not needed: the demo uses stored answers.
- Stop any other `next dev` or pipeline command: the local database serves one process at a time.
- Run `npm run dev`. Open http://localhost:3000 in a private window (the guest) and in a normal window where you sign in at `/signin` with the editor password and an empty e-mail (staff).
- Optional: `npm run demo` rebuilds the demo data to the same 900 postings.

## 1. The guest sees demo data (3 min)

- The badge at the top right: **Demo data**, with a link to sign in; hover it for what that means. Every market page has it.
- **Overview**: five key figures, the canton map, then panels titled as questions. Explanations sit behind the ⓘ by each title; under each chart there is only its source line.
- Hover a canton for its jobs and share, then click **ZH**: the whole page filters (274 jobs) and the other cantons fade. Switch on **Open to beginners**. Each filter appears as a chip; ✕ removes it.
- **Show jobs →** opens the same selection as a list.

## 2. From a number to the postings (3 min)

- **Builder** → quick question **Which roles, in which canton?**: a heat map in the map's colours. Hover **Software Developer × Zürich** (40 jobs, 30% of the role family's jobs) and click it: the job list shows exactly 40 jobs.
- **How does demand per role change?**: the 4 largest role families per month. Hover a month for every line's value; the table below holds the same numbers, and each of its rows opens its jobs.
- **CSV** and **Copy link**: the link holds the whole question, so it can be shared.

## 3. One posting, and where each value comes from (2 min)

- In **Jobs**, the selected posting stays beside the list while it scrolls. Each value carries one small origin label (**AI**, **x28**, **x28 + AI**, **Rule**); hover it for the words in the posting that back it, or switch on **Show quotes** to see them all. A dot marks required skills and languages; hover one for its quote.
- **Also counted under … broader skills** (ⓘ) names the broader skills a tool implies (Docker → Containers & orchestration), which is why a job counts in a category.
- The posting text itself is never shown, only these quotes.

## 4. Staff see the real market (2 min)

- Switch to the signed-in window: the badge turns green, **Real data · x28 sample · 286 jobs**, as of 1 Dec 2026. The pages and charts are the same.
- Open a posting: staff also get **Open original ↗**. Look for a value where x28 and the AI disagree: its label carries an amber dot, and the tip says what x28 said and that the AI's reading is used.
- Say clearly: the x28 file is a test sample (200 junior-filtered and 157 general postings), so its shares describe the sample, not the Swiss market.

## 5. How far to trust it (2 min)

- **Quality** opens with five numbers: 357 loaded, 286 counted (the ⓘ: 62 not IT, 9 duplicates), 81% of x28 tag uses mapped to ESCO or our catalogue, AI right on 90% of 120 checked values (x28: 67% on the 3 fields it gives), 173 open issues. Each section below opens on a click.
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
