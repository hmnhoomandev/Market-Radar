# Market Radar: insights plan

After the redesign ([redesign-plan.md](redesign-plan.md), phase 1), the user looked at the app in the browser on 2026-12-10 and asked for:

- the full text of a posting on Jobs, not only the values read from it;
- key insights for the Powercoders team on the Overview, instead of cards that read like data quality;
- filters by canton, by profession and by employer on the Overview;
- a Builder that offers every filter and more chart types, including a radar chart;
- whatever else would help the team get insights.

The order agreed with the user:

1. **Phase A:** these improvements.
2. **Phase B:** Human's parked features.
3. **Phase C:** the AI Radar chat.
4. **Phase D:** voice.

The user asked Claude to write this plan and carry out phases A and B in a row without asking. Decisions marked *Claude* were taken on the user's behalf; the user reviews them afterwards.

Later on 2026-12-10 the user added phase C to the same run: an AI Radar chat in the style of the site, through the OpenRouter API, that answers the main questions from the job statistics, never from invention, and shows charts. Voice through ElevenLabs comes after that (phase D). Claude moved phase C before phase B (I21).

## 1. Decisions

| # | Decision | By |
|---|---|---|
| I1 | **Overview cards, variant 3 (mixed):**<br>• a row of four numbers with a change against the previous period: IT jobs, employers, open to beginners, reachable for our learners;<br>• three insight cards: *What to learn*, *Rising skill*, *Who hires beginners*.<br>Every filter and every click on a chart changes the cards. | user |
| I2 | **"What to learn"** names the most frequent concrete technology (a programming language or a tool) in the beginner jobs of the selection. A subtitle says how much more often it appears there than in all jobs ("1.4× as often"). | user |
| I3 | **A separate panel "Which technologies?"** with two tabs:<br>• *Programming languages*;<br>• *Tools*: the products, such as Power BI, Excel, Docker or SAP S/4HANA.<br>"Which skills?" keeps skill areas and soft skills. A click on a language or tool filters the page like any other click. Tools under Methods (Scrum, ITIL, PRINCE2) are methods, not programs, so they stay under "Which skills?" (Claude). | user |
| I4 | **SQL is listed with the programming languages**, as a query language. In the catalogue it sits under Databases, but people look for it as a language. | Claude |
| I5 | **"Reachable for our learners"** means a job that is open to beginners and does not require German above B1. It does not count a job that requires German at an unstated level, because we cannot tell whether that level is reachable. The same rule is a filter ("For our learners") on every page. | Claude |
| I6 | **Profession** is two filters: role family and, inside it, the ESCO occupation. | Claude |
| I7 | **Changes compare the last 3 complete months with the 3 before.** When a period is selected, it is compared with the period of the same length just before it. The ⓘ repeats the snapshot caveat: older months hold only postings still online, so recent months look stronger. For that reason, changes in counts stay grey; only changes in shares are green or red. | Claude |
| I8 | **The old cards move:**<br>• "Beginner status unclear" goes to Quality;<br>• "German not required" stays in the ⓘ of "Which languages?";<br>• "Through agencies" stays in the ⓘ of "Who is hiring?". | Claude |
| I9 | **Posting text.** The posting page shows the text with the quotes behind each value highlighted.<br>• Guests see the invented demo text.<br>• Staff see the real text, which they already see on Review.<br>• The text never goes into a CSV.<br>• The x28 display licence for staff stays open (mvp-plan §12). | Claude |
| I10 | **Saved reports** are shared within the team: every signed-in staff member sees the list. The author, or an editor, renames or deletes a report. Guests cannot save. | Claude |
| I11 | **Context page ("People & policy").** Official statistics and rule changes, each with an official Swiss federal reference (admin.ch). It follows Human's review step: an editor drafts, checks and publishes. It is staff-only, because guests never open the real database (R3). Human's two SEM starter records come back as drafts to check. | Claude |
| I12 | **Digests become a "Brief"** for coaches: a one-page summary of a selection for the last month, with print and copy. E-mail delivery needs an e-mail provider and a scheduler; it stays parked. | Claude |
| I13 | **File intake with OCR and transcription stays parked.** It needs the AI-provider decision that Human was asked about (changes-from-main.md, question 3). | Claude |
| I14 | **AI Radar answers only from the data.** The model gets tools that call the same metric functions as the charts (`lib/metrics`): key figures, counts by any Builder dimension (with an optional split), monthly trends, what to learn and rising skills, and a lookup that turns names ("Zürich", "Python", "data jobs") into ids. The model writes the answer from the tool results. When the data cannot answer, it says so. Posting texts and job titles never go to the model. | user, details Claude |
| I15 | **Every figure can be checked.** Each tool result the answer uses is shown under it as a small chart or a row of numbers, with its base and source, "Open in Builder" and "Show jobs". | user, details Claude |
| I16 | **The same data as the page.** Guests get answers from the demo data, staff from the real data; the session decides, as for every page (R3). The panel says which data it used. When the question refers to "this" or "here", the filter of the page the user is on applies. | Claude |
| I17 | **Model and provider.** OpenRouter with `data_collection: deny` (D4), through the existing client, which gains tool calls. The model is `RADAR_MODEL`, by default `anthropic/claude-haiku-5.5`: fast and cheap, and it handles tool calls. `OPENROUTER_MODEL` stays for enrichment. | Claude |
| I18 | **Known cost.** A question is at most 600 characters. The model sees the last 8 messages and makes at most 6 tool rounds. Every visitor gets 20 questions an hour, and the whole app gets 300 a day (`RADAR_HOURLY_LIMIT`, `RADAR_DAILY_LIMIT`). The counters live in memory, so they reset when the server restarts. Each answer logs its tokens and cost, never the question. | Claude |
| I19 | **The panel.** An "AI Radar" button on every page opens a panel on the right (full screen on phones). The conversation stays while the user moves between pages. Four example questions get the user started, and answers come in the language of the question. The button appears only when `OPENROUTER_API_KEY` is set (V8). | user, details Claude |
| I20 | **Answers stream progress.** The server sends what it is looking at ("Counting by canton…"), then the figures, then the answer, so the user is not left waiting in silence. | Claude |
| I21 | **Phase C before phase B.** The user wants to try AI Radar; Human's features are smaller and do not depend on it. | Claude |

## 2. Phase A: improvements (steps run in a row)

| Step | What | Status |
|---|---|---|
| A1 | **This plan.** | ✅ |
| A2 | **Filters by canton, profession and employer:**<br>• selects for canton, role family, occupation and employer on the Overview and on Jobs;<br>• the full set on the Builder: those, plus skill, soft skill, language, experience, education and period;<br>• the "For our learners" filter (I5) on every page;<br>• each select adds a chip; chips remove values as before. | ✅ |
| A3 | **New Overview cards and the technologies panel:**<br>• four numbers with changes (I1, I7);<br>• three insight cards (I1, I2);<br>• "Which technologies?" with Programming languages and Tools (I3, I4);<br>• the new layout:<br>&nbsp;&nbsp;– map;<br>&nbsp;&nbsp;– roles with skills;<br>&nbsp;&nbsp;– technologies with languages;<br>&nbsp;&nbsp;– demand;<br>&nbsp;&nbsp;– employers with beginners;<br>&nbsp;&nbsp;– rising or falling.<br>The old cards move as I8 says. | ✅ |
| A4 | **The posting text** on the posting page, with the quotes highlighted (I9). The AI's quotes were checked against the text, so they are always marked. x28 gives tag phrases rather than quotes, so these are marked only where they appear word for word: about half of all quotes on the first real postings. | ✅ |
| A5 | **Builder:**<br>• new views: Profile (radar chart), Stacked (100 % bars), Map (when the dimension is canton);<br>• a choice of how many groups to show: top 10, 25 or 50;<br>• sort by jobs or A–Z;<br>• count as jobs, share of row or share of column;<br>• new dimensions: programming language, and "For our learners";<br>• a test that runs all 272 pairs of dimensions.<br>A profile compares up to four groups. Stacked bars use six validated colours, and the rest goes to "Other". | ✅ |
| A6 | **Insights for the team:**<br>• four more quick questions on the Builder: the skill profile of each role, where the jobs for our learners are (map), how open each role is to beginners, and which programming languages each role asks for;<br>• links on the cards: "Compare" opens programming languages by beginner status in the Builder, "All changes" jumps to the trends panel, and "All" lists the employers that hire beginners;<br>• "Share of column" in the Builder now counts all jobs in the column, also those without a value of the compared dimension. It is the same base as on the cards, so SQL shows 27 % in both places. | ✅ |
| A7 | **Checks and screenshots** as guest and as staff, on desktop and phone; the docs updated: the demo script, architecture, README, and the new definitions in metrics.md §2a. | ✅ |

## 3. Phase C: AI Radar (steps run in a row, before phase B)

| Step | What | Status |
|---|---|---|
| C1 | **This part of the plan** (I14–I21). | ✅ |
| C2 | **The engine** (`lib/radar`):<br>• tool calls in the OpenRouter client;<br>• six tools over `lib/metrics`: find values, key figures, counts with an optional split, trend, what to learn, rising and falling;<br>• the loop of model and tools, the limits (I18), and the route `app/api/radar/route.ts`, which streams progress, figures and the answer;<br>• tests with a fake model: tools, filter checks, limits, no posting text or title in any request.<br>First real questions on the demo data, in English, German and Russian: 2.5–6 s and about $0.002 each. Two fixes came from them: employers are counted without agencies, and the answer keeps the language of the question although the tools answer in English. | ✅ |
| C3 | **The panel (I19)** (`app/components/radar.tsx`):<br>• the button and the panel on every page;<br>• messages, figures (bars, key figures, a monthly line, a cross table) with "Open in Builder", "Open the Overview" and "Show jobs", example questions;<br>• the filter of the current page;<br>• desktop and phone; on a phone a link closes the panel to show the page.<br>The conversation lasts for the browser session (`sessionStorage`) and starts again when the data changes (sign-in or sign-out). Checked with real questions in English, German and Russian, as guest and as staff: 4–7 s and $0.0014–0.0025 per question. | ✅ |
| C4 | **Checks with the real model:** questions as guest and as staff, in three languages, on desktop and phone; a question the data cannot answer (salaries) and one that asks it to guess (2030) are both declined with what the data does cover. Docs: architecture, README, demo script, `.env.example`. | ✅ |

## 4. Phase B: Human's features (steps run in a row)

| Step | What | Status |
|---|---|---|
| B1 | **Saved reports (I10):**<br>• "Save" on the Builder and on the Overview stores the address with a name, suggested from the question and the filter;<br>• "Saved reports" (`/reports`, in a new Team group of the menu) lists them for staff, with open, rename and delete; the author or an editor may change one;<br>• stored in the real database (`db/004_reports.sql`, `lib/reports.ts`); guests see no Save button.<br>Checked in the browser as staff and guest; the test reports were deleted again. | ✅ |
| B2 | **Brief for coaches (I12):**<br>• `/brief` (Brief, in the Market group, for everyone): one month of a selection, by default the last complete month; a month select, "+ Canton", "+ Role family", "+ Occupation", "+ Skill or tool" and the on/off filters;<br>• the sheet: new postings, employers hiring directly, open to beginners, for our learners (each against the month before), roles and technologies asked most, what beginner jobs ask for, employers hiring beginners directly, skills on the rise, and the snapshot caveat;<br>• "Print" prints the sheet alone on one A4 page; "Copy as text" copies it as plain text with the page address (`lib/metrics/brief.ts`, `briefText`).<br>Checked in the browser as guest and staff, on desktop and phone, and in print. | ✅ |
| B3 | **Context page (I11):**<br>• "People & policy" (`/policy`, in the Team group, staff only): published population statistics and rule changes side by side, each with its official source and who checked it;<br>• Human's rules from main (`lib/editorial.ts`) kept in `lib/context.ts`: an HTTPS reference on admin.ch or ch.ch (subdomains included); a statistic needs a population, a unit, a number of 0 or more and the disclosure check; fewer than 5 people show as suppressed;<br>• editors save a record for review, then publish it after ticking "I opened the official source and every detail matches it"; a change to a published record stays a draft until it is published; archive takes it off the page;<br>• Human's two SEM records come back as drafts through "Add the SEM starter drafts" (nothing is published on its own); stored in `db/005_context.sql` (`radar_context`).<br>Checked in the browser on a throwaway database, so nothing was published in the real one. | ✅ |
| B4 | **Checks, screenshots, docs;** the hand-over note for Human (changes-from-main.md) updated.<br>Every page opened as guest and staff without browser errors; README, architecture, metrics (the brief) and the demo script (17 minutes, with the brief and the team pages) updated; changes-from-main.md describes Human's features on the new model and asks two new questions. | ✅ |

**Every step:**
- run lint, typecheck, tests and build;
- check in the browser;
- make a local commit.

**Rules from the earlier plans still hold:**
- nothing is pushed without the user's permission;
- x28 data never goes into Git;
- the demo data stays generated;
- AI calls only go through OpenRouter, with `data_collection: deny`.

## 5. Later

- **Phase D: voice** through ElevenLabs. On 2026-12-10 it became a larger plan of its own, with AI Radar on its own page and three modes: [radar-plan.md](radar-plan.md).
- Parked:
  - e-mail delivery of the brief;
  - file intake (I13);
  - real trends from repeated x28 deliveries. The `first_seen` and `last_seen` columns already exist for this.
