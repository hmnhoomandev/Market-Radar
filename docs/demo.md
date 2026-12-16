# Market Radar: demo script

About 20 minutes, on a local copy. The story: the same pages work for everyone; guests see invented data, staff see the real x28 sample, and every number opens the postings behind it.

Numbers below are from the demo data (900 invented postings, as of 9 Dec 2026) and from the x28 test sample (357 postings, as of 1 Dec 2026).

## Before the demo

- `.env.local` has `LOCAL_DATABASE=1`, an `EDITOR_PASSWORD` and a `SESSION_SECRET`. The pages use stored AI answers; only AI Radar needs `OPENROUTER_API_KEY` (without it, its button does not appear), and its voice `ELEVENLABS_API_KEY`.
- Stop any other `next` or pipeline command: the local database serves one process at a time.
- Run `npm run build`, then `npm start` (the production build: pages and AI Radar respond faster than with `npm run dev`). Open http://localhost:3000 in a private window (the guest) and in a normal window where you sign in at `/signin` with the login `admin` and the editor password (staff).
- Optional: `npm run demo` rebuilds the demo data to the same 900 postings.

## 1. The guest sees demo data (3 min)

- The badge at the top right: **Demo data**, with a link to sign in; hover it for what that means. Every market page has it.
- **Overview**: four key figures with their change against the three months before: 900 IT jobs, 36 employers hiring directly, 28% open to beginners (256 jobs), 11% for our learners (103 jobs: open to beginners and no German above B1). Changes in counts stay grey (the ⓘ says why); changes in shares are green or red.
- Three cards answer the team's questions: **What to learn** (SQL, in 27% of 256 beginner jobs), **Rising skill** (Machine learning & AI, +6.6 points) and **Who hires beginners** (Lavaux Numérique SA, 15 of 164). **Compare** opens the same question in the Builder.
- Then the canton map and panels titled as questions, among them **Which technologies?** with programming languages and tools. Explanations sit behind the ⓘ by each title; under each chart there is only its source line.
- Hover a canton for its jobs and share, then click **ZH**: the whole page filters (274 jobs) and the other cantons fade. Pick **Open to beginners** in **+ Only** (with For our learners, Direct employers only and Hide stale postings), or a role family from **+ Role family**. Each filter appears as a chip; ✕ removes it. The count at the end of the filter row (**274 jobs →**) opens the same selection as a list.

## 2. From a number to the postings (3 min)

- **Builder** → quick question **Which roles, in which canton?**: a heat map in the map's colours. Hover **Software Developer × Zürich** (40 jobs, 30% of the role family's jobs) and click it: the job list shows exactly 40 jobs.
- **How does demand per role change?**: the 4 largest role families per month. Hover a month for every line's value; the table below holds the same numbers, and each of its rows opens its jobs.
- **Skill profile of each role**: a radar chart of skill areas for up to four role families. **Where are the jobs for our learners?**: the same map, for the 103 jobs our learners can reach.
- **CSV** and **Copy link**: the link holds the whole question, so it can be shared.

## 3. Ask AI Radar (5 min)

- On the Overview filtered to **ZH**, click **AI Radar** at the bottom right. Its own page opens, with **Here: Zürich** above the question: "here" means the filter of the page it came from. The mode menu has **Tour**, **Grains** and **Chat**; the settings hold the voice, chosen by ear from six.
- **Tour**: pick it and click **Tell me about this selection**. After about 10 seconds the answer is spoken while the site's own pages move to the left of the chat: each sentence's bar, card or canton lights while it is talked about (274 jobs in Zürich, 71 open to beginners, 21 for our learners; the wording varies, the numbers come from the data). **Show again** replays it.
- Click ✕ on **Here: Zürich**: the next questions are about all jobs.
- **Chat**: pick it and type **Where are the most jobs for our learners?** (the same as one of the examples shown in a new conversation). The charts the answer uses appear on the left, each with its selection, source and base, and **Open in Builder** / **Show jobs** to check them; then the text is written on the right: Zürich 21 of 103, Genève and Vaud 18 each. **Listen** reads it aloud with the word being said highlighted.
- **Grains**: pick it and press the microphone. Ask **What should a beginner learn?** in any language: the words appear in the box as you speak. Press **Enter** to stop, check the text, press **Enter** again to send. One grain is one job: the stage builds bars of grains for what the answer names, and for **Where are the jobs?** it fills the map of the cantons. Hover a grain for its job; a click opens the posting in a new tab. The lit grains are always as many as the number counted.
- Follow up in another language, or with one of the suggested questions under the answer: it keeps the conversation and answers in the language of the question.
- Ask **How much does a junior developer earn?**: there are no salaries in the data, and it says so instead of guessing.
- Say clearly: every number is checked against the data before it is shown or spoken. A question costs under a cent; the voice is made by ElevenLabs. Guests get answers from the demo data (20 questions an hour), staff from the real data.

## 4. One posting, and where each value comes from (2 min)

- In **Jobs**, the selected posting stays beside the list while it scrolls. Each value carries one small origin label (**AI**, **Source**, **Source + AI**, **Rule**); hover it for the words in the posting that back it, or switch on **Show quotes** to see them all. A dot marks required skills and languages; hover one for its quote.
- **Also counted under … broader skills** (ⓘ) names the broader skills a tool implies (Docker → Containers & orchestration), which is why a job counts in a category.
- **Read the text ↓** opens the posting text with the quotes marked; hover a mark for the value it backs. x28 gives tag phrases rather than quotes, so on real postings about half of the x28 values find their words in the text.

## 5. A brief for coaches (1 min)

- **Brief** in the menu: one sheet about the last complete month. For the demo data, November 2026: 121 new IT postings (+10% against October; the count is grey for the same snapshot reason), 29 employers hiring directly, 23% open to beginners, 10% for our learners; then the roles and technologies asked most (SQL in 36%), what the 28 beginner postings ask for, the employers that hire beginners directly and the skills on the rise.
- Pick another month or add **+ Canton**: the whole sheet follows, as on the Overview.
- **Print** prints the sheet alone on one A4 page; **Copy as text** gives the same numbers as plain text with the link, ready for a message to learners or colleagues.

## 6. Staff see the real market (2 min)

- Switch to the signed-in window: the badge turns green, **Real data · x28 sample · 286 jobs**, as of 1 Dec 2026. The pages and charts are the same.
- Open a posting: staff also get **Open original ↗**. Look for a value where the source and the AI disagree: its label carries an amber dot, and the tip says what the source said and that the AI's reading is used.
- Say clearly: the x28 file is a test sample (200 junior-filtered and 157 general postings), so its shares describe the sample, not the Swiss market.

## 7. The team's own pages (2 min)

- On the Overview, filter **ZH** and **Open to beginners**, then **Save** at the top right: the name is suggested from the filter. **Team → Saved reports** lists it for every signed-in colleague; it opens with today's data, and the author or an editor can rename or delete it.
- **Team → People & policy**: official statistics and rule changes next to the market, each with its admin.ch source. As an editor, **Add the SEM starter drafts** brings back Human's two records as drafts in review: people with protection status S at the end of 2025 (71,762) and the Federal Council's extension of status S to 4 March 2028.
- To publish one, open its source, compare every detail, tick the check and click **Publish**; it then shows for all staff with who checked it and when. A statistic needs its population and a disclosure check, and counts under 5 people show as suppressed.
- Say clearly: the two SEM records are drafts nobody has checked yet in this app; check them against SEM before publishing.

## 8. How far to trust it (2 min)

- **Data** (signed in) opens on **Sources**: a card per source with its way to get more, and the load history. Its **Quality** tab shows stored → used with the reasons, three questions (is the AI right, is the information complete, how fresh is it), what needs a look, and the technical details folded.
- Say clearly: Claude did the spot check on the user's behalf, so these accuracy figures are a first reading, not an independent check.
- Open **Open issues** → **Latest issues**: each links to its posting, including jobs the AI moved out of IT, which show why they are not counted.
- **Check postings** leads to the spot check, where people label 20 postings to measure the AI and x28.

## 9. Next (1 min)

- Next: decide what to keep from AI Radar's three modes after the demo (`docs/radar-plan.md`). Parked: e-mail digests (they need an e-mail provider and a scheduler) and file intake with OCR and transcription.
- The new data source becomes a second adapter in `lib/sources/`, beside x28 and the demo.
- Open questions for x28: history, seniority for all postings, and the licence terms for AI processing and display (`docs/mvp-plan.md` §12).
- Open questions for Human are in `docs/changes-from-main.md` and `docs/ai-radar-for-human.md`.

## If something goes wrong

- "Demo data unavailable" for guests: stop the server, run `npm run demo`, start the server again.
- "Storage unavailable" for staff: check `LOCAL_DATABASE=1` in `.env.local`.
- A page hangs on start: another process holds the local database. Stop it and restart `npm start`.
