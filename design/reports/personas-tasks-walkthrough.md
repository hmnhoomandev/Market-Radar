# Market Radar: personas, jobs-to-be-done, cognitive walkthrough, usability test plan

Read-only run. No repo files edited, nothing committed. Evidence: live app at localhost:3001 (demo data, 900 jobs), built-in browser at 1440x900 and 375x812, `/` and `/builder`. Skills used: user-persona, jobs-to-be-done, usability-test-plan. Complements `builder-critique.md` (visual hierarchy); IDs like F1 refer to that file.

**Caveat:** this is an expert walkthrough, not research with real people. Personas are *proto-personas* from the app's stated audience (Powercoders programme and placement staff, career-switcher learners); every behaviour claim is a hypothesis for the test in section 5 to confirm. I did not run `/jobs` or `/brief` in depth.

## 1. Personas (2, proto)

### Persona A (primary): Lena Keller, placement and programme staff, Powercoders
> "I need one number and one reason I can say out loud in a partner meeting."

- 34, programme coordinator. Reads dashboards weekly, not daily. Comfortable with Excel and filters, not with "dimensions". German first, English fine.
- **Goals:** pick which cantons and employers to approach for placements; decide which skills the next cohort curriculum should stress; show funders and employers evidence; send a finding to a colleague.
- **Frustrations:** terms that mean something specific to Powercoders but are not explained where she sees them ("For our learners"); numbers she cannot defend (multi-value counts, "month created"); having to rebuild a view she built last week.
- **Behaviour:** starts from a question in her head, not from a dimension. Prefers ready answers over building. Shares by pasting a link into Slack or email.
- **Design implications:** question-first entry points; plain-language definitions on the page; every result shareable with a takeaway sentence; caveats visible.
- **Why primary:** she is the product's owner-user, comes back repeatedly, and the "For our learners" concept exists for her.

### Persona B: Mehmet Aydin, career-switcher, learner (before and during the bootcamp)
> "I just want to know what to learn first so I'm not wasting my three months."

- 29, ex-logistics, wants a first IT job in the Zurich area. German B1, English good. Little vocabulary: "role family", "canton split", "heat map" are all foreign.
- **Goals:** choose a path (support, data, dev); know the 3 to 5 skills worth learning first; see whether junior jobs near him exist; feel it is not hopeless.
- **Frustrations:** jargon; a screen full of dropdowns; numbers with no "so what"; not knowing if a figure is about him (beginners) or the whole market.
- **Behaviour:** mobile first, short sessions; taps what looks like a question; gives up after about 2 minutes without a clear answer.
- **Design implications:** a "for beginners" lens that is obvious and on by default for him; a ranked "learn first" list in his own words; mobile must show the answer immediately.
- **Secondary** because he is likely reached through staff, not as a daily user, but his tasks (2 and 3) are the product's promise.

**Research gaps:** no interviews, analytics or support data were available. Unknown: how staff actually share findings today; whether learners ever see this app themselves or only through staff; how many of each persona are on phone. First test round should confirm these.

## 2. Jobs-to-be-done

Format: *When [situation], I want to [motivation], so I can [outcome].*

### Lena (staff)
| Dimension | Job |
|---|---|
| Functional | When a new cohort is about to graduate, I want to see where beginner-friendly jobs are and which employers hire them, so I can aim placement outreach. |
| Functional | When planning the curriculum, I want to know which skills beginner jobs ask for most, so I can justify what we teach. |
| Functional | When a colleague or partner asks "what does the market say?", I want to send one link that shows the exact answer, so I do not have to explain filters. |
| Emotional | I want to feel certain a number will survive a partner asking "how was that counted?". Avoid: being caught quoting a misleading figure. |
| Social | I want to look data-literate and prepared to colleagues, funders and employers. |

Job stages: **Define** (what am I asking) > **Locate** (find the right view) > **Prepare** (set filters) > **Confirm** (is this the right slice, how counted) > **Execute** (read the answer) > **Monitor** (what changed) > **Modify** (tweak) > **Conclude** (share or export).
Underserved: Define and Locate (answer starts from dimensions, not questions), Confirm (definitions behind ⓘ), Conclude (Copy link gives no feedback, no takeaway in the title).

### Mehmet (learner)
| Dimension | Job |
|---|---|
| Functional | When choosing what to study first, I want a short ranked list of skills that entry-level jobs ask for, so I can start learning today. |
| Functional | When deciding where to apply, I want to see which places and roles have jobs I can realistically get, so I stop wasting applications. |
| Emotional | I want to feel it is possible and that I am not behind. Avoid: feeling stupid in front of a dashboard. |
| Social | I want to tell my family and mentor a clear reason for my path. |

Current "solutions" he hires instead: job boards (jobs.ch, LinkedIn), YouTube "roadmap" videos, asking a mentor. These give concrete jobs, not market shares, so Market Radar must win on "which skills, how often, for beginners".

**Opportunities:** (1) question-led entry on every page; (2) one-sentence takeaway above each result; (3) "beginner" lens that is named in learner words; (4) visible caveats; (5) shareable result with confirmation.

## 3. Cognitive walkthrough

Four questions per step (Wharton): **Q1** will the user try to achieve the right effect? **Q2** will they notice the correct action is available? **Q3** will they connect the action with the effect? **Q4** after acting, will they see progress? Verdict: OK / friction / fail.

### Task 1: "Which roles are most in demand in Zurich?"
Persona: Lena.

| Step | Q1 | Q2 | Q3 | Q4 | Notes |
|---|---|---|---|---|---|
| `/`: pick "+ Canton" > Zürich | OK | OK | friction | OK | "+ Canton" reads as "add something", but it is the filter. Chip "Canton Zürich" and "Clear all" appear: good feedback. 5 dropdowns ("+ Canton", "+ Role family", "+ Occupation", "+ Employer", "+ Only") above the fold; "+ Only" gives no hint it holds the four yes/no flags. |
| Find roles on `/` | OK | **friction** | OK | OK | "Which roles?" panel is below map, skills and others. At 1440 the whole page is long; on 375 the roles panel sits at y=2285 (about 3 screens) after a map that is redundant once Zürich is selected. |
| Read answer | OK | OK | friction | OK | Bars show "Share" and "Jobs", but "Share" of what? No sentence like "Software Developer leads in Zurich (13%, 36 of 268)". |
| Alternative: `/builder` | friction | **fail** | | | Default shows Role family for all Switzerland. The place to add Zurich is the "+ Canton" select at the bottom of a long Filters list, while the 10 quick-question chips at the top do not mention Zurich and one chip ("Which roles, in which canton?") opens a heat map of all cantons. A user who types the question will likely click that chip, get a role x canton matrix, and have to read the Zürich column. Works, but is not "top roles in Zurich". |

Hesitations: which of the 10 chips; whether to use Overview or Builder (nothing says "Overview for quick answers, Builder for custom").
Verdict: **achievable in about 6 actions on `/`; slower and more error-prone on `/builder`.**

### Task 2: "Which skills should a beginner learn first?"
Persona: Mehmet.

| Step | Q1 | Q2 | Q3 | Q4 | Notes |
|---|---|---|---|---|---|
| `/`: "What to learn" card | OK | OK | OK | friction | Answer exists: "SQL: in 25% of 262 beginner jobs". Strong. But it shows 1 skill + "Next: Microsoft 365 21%, Windows 21%"; "Compare" link is unexplained; "about as often as in all jobs" is confusing for a learner (is SQL good or not?). |
| Builder chip "What skills do beginner jobs ask for?" | OK | OK | OK | friction | Opens `Skill` bars filtered by "Open to beginners". Title just says "Skill"; no sentence. **Top results: Operating systems 30%, Office suite 29%, SQL / relational databases 25%.** The Overview says SQL is first. Same population (262 beginner jobs), different vocabulary (Overview uses technologies, Builder "Skill" uses broader groups). A learner sees two different "#1" answers and does not know which to trust. "Operating systems" is not something you can learn first. |
| Choose Compare option by hand | **fail** | | | | Compare has 17 options; five overlap for this task: Skill category, Skill, Tool, Programming language, Soft skill. Nothing tells a beginner which one means "what do I study". |
| Learner reading "Open to beginners" | friction | | | | Tag in Filters is a toggle named like a result. Learner reads it as a feature, staff as a filter. |

Verdict: **Overview card works; Builder gives a conflicting top answer.** This is the highest-trust risk found.

### Task 3: "Where are the jobs for our learners?"
Persona: Lena (and Mehmet for "beginners").

| Step | Q1 | Q2 | Q3 | Q4 | Notes |
|---|---|---|---|---|---|
| `/`: tile "For our learners 11%" | OK | OK | friction | friction | Tile is a link, but the **definition** (beginner-friendly AND German not above B1) lives only in the ⓘ tooltip. The sibling tile "Open to beginners 29%" differs 29% vs 11% without a visible reason. A first-timer will think one is a bug. |
| Where are they geographically | OK | friction | OK | OK | Click tile to filter, then read the Overview map: works, but map and canton list already sat above the roles; after filtering the user must notice the map changed. |
| Builder chip "Where are the jobs for our learners?" | OK | OK | OK | OK | Best-working path: map with ZH 16, VD 23 etc. and "For our learners" chip in Filters. Friction: title is only "Canton", so on a shared screenshot the "for our learners" part is invisible; small numbers on map cells; no ranked list next to map. |
| Dead end | | | | | Map cells are tapped to open jobs (per prior critique F15), touch cannot reveal tooltips. |

Verdict: **achievable by chip in 1 click; comprehension of "learners" depends on a hidden tooltip.**

### Task 4: "Share this result with a colleague."
Persona: Lena.

| Step | Q1 | Q2 | Q3 | Q4 | Notes |
|---|---|---|---|---|---|
| Builder: "Copy link" button | OK | OK | OK | **fail** | Click produced **no visible confirmation** (no "Copied", no live region: `aria-live` count 0). In my test the clipboard call also **threw an unhandled promise rejection** (`NotAllowedError`, probably sandbox permissions, but a failure would be equally silent for users on non-secure contexts or blocked browsers). User will click 2 or 3 times or paste to check. |
| Builder: what the colleague sees | | | friction | | The link carries the whole question (strength), but a colleague opening it lands on the controls plus a chart titled with the dimension only; no sentence, no note on demo data vs real data beyond a small badge. |
| Overview `/` | **fail** | | | | No Copy link, CSV or share action at all. The URL does hold filters, but users do not know that. Task fails unless they copy the address bar. |
| Mobile | friction | | | | "Copy link" sits at y=1388 on 375px (about 1.7 screens down) after 10 chips and the 4-step controls. |

Verdict: **works on Builder only by chance of feedback; no confirmation, no share on Overview.**

### Cross-cutting: "many filters and what each does"
Counted on `/builder` (desktop):
- **Setup controls:** Compare (17 options) + Split by (16 + "Nothing") + 7 chart types + count (3) + Top 10/25/50 + Most jobs / A to Z. That is about 7 groups before any filter.
- **Filters:** 4 yes/no flags, then up to 9 "+" selects (Canton, Role family, Occupation, Employer, Skill or tool, Soft skill, Language, Experience, Education). `Skill or tool` has a very long grouped list.
- **Overview `/`:** 5 "+" dropdowns, From/To month, and 4 KPI tiles that are also filters, plus clickable names in cards. The same filter can be set in 3 places (dropdown, KPI tile, card name), and nothing says tiles are filters except a tooltip (a 16px ⓘ).

Findings specific to filters:
1. **"+" label pattern.** "+ Canton" reads as add-another, not "choose a canton"; users do not know a "+" dropdown **filters the page** rather than adds a column.
2. **"Only" is a dumping ground.** The Overview "+ Only" dropdown holds Open to beginners, For our learners, Direct employers only, Hide stale postings: four unrelated rules with no explanation.
3. **Duplicate labels in Occupation.** The list repeats names ("software developer (84)" and "software developer (20)", "web developer" twice, "ICT consultant" twice, "ICT system administrator" twice, "ICT system integration consultant" twice). A user cannot tell which to pick; no group headers. This is a dead end for Lena and a trust problem.
4. **"Employer" mixes agencies and direct employers** (Gipfelwerk Personal AG, Talentfluss Recruiting GmbH, "Lac Bleu Placement SA"), while a separate "Direct employers only" flag exists in another menu. Staff will want one or the other and have to know the flag exists.
5. **Same words, two meanings.** "Open to beginners" and "For our learners" are both a *filter flag* and a *Compare option* ("Compare: Open to beginners"); in Builder you can filter and compare the same field. Confusing for Jordan-type first-timers.
6. **State is hard to read.** Only active chips show ("Open to beginners x", "Clear all"); the total effect on the number is in the "900 jobs" counter, which is easy to miss. Also "From / to" months are not marked as a filter chip until chosen.
7. **No "why is this empty" bridge:** unavailable chart types (Stacked, Heat map, Map) are dimmed; reason only in title (builder-critique F4).

## 4. Prioritised findings (human side)

| # | Sev | Finding | Who | Task | Suggested direction |
|---|---|---|---|---|---|
| H1 | High | Builder "Skill" top answer (Operating systems, Office suite, SQL) contradicts Overview "What to learn: SQL" for the same beginner jobs. | Mehmet, Lena | 2 | One vocabulary: make "learn first" use the same unit on both pages; or label which level each shows ("skill groups" vs "technologies"). |
| H2 | High | "For our learners" is defined only inside ⓘ; 11% vs "Open to beginners" 29% looks like a bug. | Lena, Mehmet | 3 | Show the rule as a subtitle on the tile ("beginner jobs, German up to B1"). Name tiles in learner terms. |
| H3 | High | Copy link: no confirmation, silent clipboard failure; no share on Overview. | Lena | 4 | Toast or "Copied" state with `role=status`; fallback (select text/`prompt`) on failure; add Copy link to Overview. |
| H4 | High | Results have no sentence that answers the question; title is the dimension. | All | 1 to 4 | Computed headline from builder-critique F2. |
| H5 | High | Entry: two pages, 10 chips, 5 dropdowns, 17 Compare options; no signpost for "which page for what". | Both | 1 | Short question-first intro on Overview; chips that cover the four seed questions; mark Overview = quick answers, Builder = custom. |
| H6 | Med | Occupation list has duplicate labels; Employer list mixes agencies. | Lena | 1 | Disambiguate (add occupation group or code), separate agencies, or hide Occupation behind "Advanced". |
| H7 | Med | "+ Only" and "+ X" labels do not say what they do. | Both | 1, 3 | "Filter by canton", "More filters: beginners, direct employers..." |
| H8 | Med | Mobile: roles at y=2285 (Overview), Builder Copy link at y=1388, result at about 1570. | Mehmet | 1 to 4 | Same as builder-critique F1; plus collapse the Overview map once a canton is chosen. |
| H9 | Med | Same filter settable in 3 places (dropdown, KPI tile, card name) without cue. | Both | 3 | Style tiles as "filter" buttons, show pressed state. |
| H10 | Low | Compare has five overlapping skill-ish options. | Mehmet | 2 | Group the select (Who/Where/What skills/How) with optgroups. |

## 5. Usability test plan (5 participants, moderated, remote)

### 5.1 Goal and research questions
1. Can people get a correct answer to the four core questions without help, and how fast?
2. Do they understand "For our learners", "Open to beginners", "+ filter" and "Split by"?
3. Where do they look for the answer: Overview or Builder, and do the quick-question chips help?
4. Do they trust the numbers and understand how they are counted?
5. Can they share a result so a colleague sees the same thing?

### 5.2 Method
Moderated, remote (screen share) or in person, 45 minutes, think-aloud, desktop for all plus a 10-minute phone block for P3 to P5. Facilitator and a note-taker. Run on a fresh browser with demo data. Test environment: the Docker build at the branch under test (same URL for all, no logins). Record screen and audio with consent. No coaching; "what would you do next?" only.

### 5.3 Participants (5)
| Slot | Profile |
|---|---|
| P1, P2 | Powercoders programme or placement staff (or similar: bootcamp or recruiter staff). Weekly use of dashboards. |
| P3, P4, P5 | Career-switchers considering IT, no IT job yet; at least one German B1 or below; at least two mainly on phone. |

Screener: age 20 to 55, lives in Switzerland, no prior use of Market Radar, not a UX or data professional, can speak English or German for the session. Incentive per org policy (about CHF 40 voucher for learners). Five participants will surface most major problems (Nielsen), but two staff is thin: if budget allows, run 2 extra staff.

### 5.4 Tasks (read as scenarios; success criteria precomputed against demo data)

| # | Scenario (read aloud) | Start | Success criteria | Target time | Max |
|---|---|---|---|---|---|
| T1 | "You are preparing a meeting about the Zurich market. Which roles have the most job ads in Zurich?" | Overview | Names **Software Developer** (or reads it from a list filtered to ZH) without help. Fail: reads all-Switzerland data; partial: right data but cannot say the number. | 90 s | 4 min |
| T2 | "A friend wants to switch to IT and has no experience. Which skills should they learn first?" | Overview | Names a skill from beginner-job data (SQL first on Overview; accept Git, Microsoft 365, Office suite as long as they used a beginner lens). Record whether they notice the difference with Builder if they visit it. | 2 min | 5 min |
| T3 | "Our learners speak German up to B1. Where in Switzerland are the best chances for them?" | Overview | Applies the "For our learners" lens (tile or chip) and names the top canton (Vaud then Zürich for demo data: confirm before the test). Success also requires saying what "learners" means. | 2 min | 5 min |
| T4 | "Send what you just found to a colleague so they see the same thing." | Wherever they are | Link copied and participant states they believe it was copied; colleague's view matches (verify by opening link in a new window). Fail: screenshots only, or unsure. | 60 s | 3 min |
| T5 | "Which employers hire beginners directly, not through agencies?" | Overview | Uses "Direct employers" with "Open to beginners"; names Lavaux Numérique SA. | 2 min | 5 min |
| T6 | "Compare which programming languages are asked in beginner jobs versus the rest." | Builder | Uses Compare = Programming language and Split by = Open to beginners (or the matching quick question). Partial if they use the chip. | 3 min | 6 min |
| T7 (mobile, P3 to P5) | Repeat T1 on a phone. | Phone | Same as T1; record scroll distance and time. | 2 min | 4 min |

Counterbalance order of T1 to T3 across participants (Overview first for P1, P3, P5; Builder first for P2, P4).
Verify expected answers against the live data before the first session; the demo data can change.

### 5.5 Metrics
- Task success (complete / partial / fail), target >= 80% on T1 to T4.
- Time on task, clicks to answer, wrong-turn count (clicks that leave the right path).
- Help requests and moderator hints (0 allowed before marking "success").
- Post-task **SEQ** (1 to 7) per task; **SUS** at end; one **comprehension check**: ask them to say in their own words what "For our learners" means (correct = beginner jobs and German up to B1).
- Trust: "How confident are you in this number?" 1 to 5, and "How was it counted?" (free).
- Qualitative: top 3 confusions, unprompted quotes.

### 5.6 Facilitation guide
**Intro (5 min).** "Thanks for helping. We are testing the tool, not you; there are no wrong answers. Please think aloud. I may not answer questions, because I want to see what you would do alone. The data is made up for the test. May I record screen and voice? You can stop any time." Warm-up questions: role, how they look at market data today (staff) or look for IT jobs (learners), device used.

**Tasks (30 min).** For each: read scenario, hand only the scenario card, say "Tell me when you have an answer." Probes (only after the task): "What were you expecting to see?", "What does this word mean to you?" (point at "For our learners", "+ Canton", "Split by"), "What would you click next?". Do not explain labels.

**Debrief (8 min).** SUS; "What was the most confusing thing?", "Which words would you change?", "Where would you go first next time: Overview or Builder?", "What would you need before you could quote a number from here in a meeting?". Thank and close.

### 5.7 Data collection and observation template
Per task row: participant, task, start page, first click, path (list), wrong turns, hesitation over 5 s (where), quote, outcome (C/P/F), time, SEQ, severity of issue (0 to 4), device. Tag issues to the walkthrough IDs (H1 to H10) to see which were confirmed.

### 5.8 Analysis
After all sessions: affinity-cluster issues, count participants affected (x/5), rate severity (frequency x impact x persistence), list top 5 fixes with owner. Report success/time/SEQ per task, SUS per persona group, and a "confirmed / refuted" table of H1 to H10. Compare with the same test after fixes for before/after.

### 5.9 Pilot checklist
- [ ] Container up at the URL, demo data loaded (900 jobs), same build for every session.
- [ ] Expected answers for T1 to T6 re-checked against live data on the day.
- [ ] Clipboard works in the testing browser (otherwise T4 measures the browser, not the app); paste target ready (Notes or chat).
- [ ] Screen recording, consent and NDA sheet ready; phone mirroring works.
- [ ] Scenario cards printed or in a chat; no label names in the scenarios (avoid "Canton", "learners" jargon where possible, except in T3 where the term is the thing under test).
- [ ] One dry run with a colleague; adjust timing to fit 45 minutes.
- [ ] Reset between sessions: clear cookies and open a clean URL; close old tabs.

## 6. Not done
No real participants; Persona facts are assumptions. `/jobs` and `/brief` were not walked; I did not test sign-in or Save report (staff features); keyboard/screen-reader use was not walked (see builder-critique for a11y). Clipboard failure may be a sandbox artefact, so re-check in a normal browser before treating it as a bug (the missing confirmation is a real finding regardless).
