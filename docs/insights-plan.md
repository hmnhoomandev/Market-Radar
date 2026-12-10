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
3. **Phase C:** the AI Radar chat, discussed with the user first.
4. **Phase D:** voice.

The user asked Claude to write this plan and carry out phases A and B in a row without asking. Decisions marked *Claude* were taken on the user's behalf; the user reviews them afterwards.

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

## 2. Phase A: improvements (steps run in a row)

| Step | What | Status |
|---|---|---|
| A1 | **This plan.** | ✅ |
| A2 | **Filters by canton, profession and employer:**<br>• selects for canton, role family, occupation and employer on the Overview and on Jobs;<br>• the full set on the Builder: those, plus skill, soft skill, language, experience, education and period;<br>• the "For our learners" filter (I5) on every page;<br>• each select adds a chip; chips remove values as before. | ✅ |
| A3 | **New Overview cards and the technologies panel:**<br>• four numbers with changes (I1, I7);<br>• three insight cards (I1, I2);<br>• "Which technologies?" with Programming languages and Tools (I3, I4);<br>• the new layout:<br>&nbsp;&nbsp;– map;<br>&nbsp;&nbsp;– roles with skills;<br>&nbsp;&nbsp;– technologies with languages;<br>&nbsp;&nbsp;– demand;<br>&nbsp;&nbsp;– employers with beginners;<br>&nbsp;&nbsp;– rising or falling.<br>The old cards move as I8 says. | ✅ |
| A4 | **The posting text** on the posting page, with the quotes highlighted (I9). The AI's quotes were checked against the text, so they are always marked. x28 gives tag phrases rather than quotes, so these are marked only where they appear word for word: about half of all quotes on the first real postings. | ✅ |
| A5 | **Builder:**<br>• new views: Profile (radar chart), Stacked (100 % bars), Map (when the dimension is canton);<br>• a choice of how many groups to show: top 10, 25 or 50;<br>• sort by jobs or A–Z;<br>• count as jobs, share of row or share of column;<br>• new dimensions: programming language, and "For our learners";<br>• a test that runs all 272 pairs of dimensions.<br>A profile compares up to four groups. Stacked bars use six validated colours, and the rest goes to "Other". | ✅ |
| A6 | **Insights for the team:**<br>• four more quick questions on the Builder: the skill profile of each role, where the jobs for our learners are (map), how open each role is to beginners, and which programming languages each role asks for;<br>• links on the cards: "Compare" opens programming languages by beginner status in the Builder, "All changes" jumps to the trends panel, and "All" lists the employers that hire beginners;<br>• "Share of column" in the Builder now counts all jobs in the column, also those without a value of the compared dimension. It is the same base as on the cards, so SQL shows 27 % in both places. | ✅ |
| A7 | **Checks and screenshots** as guest and as staff, on desktop and phone; the docs updated. | |

## 3. Phase B: Human's features (steps run in a row)

| Step | What | Status |
|---|---|---|
| B1 | **Saved reports (I10):**<br>• "Save" on the Builder and on the Overview stores the address with a name;<br>• a "Reports" page lists them for staff, with open, rename and delete;<br>• stored in the real database (`db/004_reports.sql`). | |
| B2 | **Brief for coaches (I12):**<br>• a one-page summary of a selection: new postings, top roles, top technologies, employers that hire beginners, rising skills;<br>• print and "Copy as text". | |
| B3 | **Context page (I11):**<br>• official statistics and rule changes for staff;<br>• an editor drafts, reviews and publishes; every record needs an official admin.ch reference;<br>• stored in `db/005_context.sql`. | |
| B4 | **Checks, screenshots, docs;** the hand-over note for Human (changes-from-main.md) updated. | |

**Every step:**
- run lint, typecheck, tests and build;
- check in the browser;
- make a local commit.

**Rules from the earlier plans still hold:**
- nothing is pushed without the user's permission;
- x28 data never goes into Git;
- the demo data stays generated;
- AI calls only go through OpenRouter, with `data_collection: deny`.

## 4. Later

- **Phase C: AI Radar**, as in redesign-plan.md §4, discussed with the user before the build.
- **Phase D: voice** through ElevenLabs.
- Parked:
  - e-mail delivery of the brief;
  - file intake (I13);
  - real trends from repeated x28 deliveries. The `first_seen` and `last_seen` columns already exist for this.
