# Filters & controls audit: Builder and Overview (impeccable audit + clarify, read-only)

Scope: only filters, chips, toggles, selects and their wording, grouping, defaults and feedback. No repo files edited.
Evidence: source (`filters.tsx`, `controls.tsx`, `builder/page.tsx`, `explorer.ts`, `filter.ts`, `builder.ts`, `overview/page.tsx`), live app at 1440 and 375 (Builder default, Builder heat + filters, Overview default, Overview with 4 active filters).
Degraded run: `impeccable detect` and the live overlay were not run; findings are from reading and looking. Not verified: whether the Overview KPI cards are clickable toggles (they tint when a flag is on, but I did not click them).

## 1. The core problem in one paragraph

A person sees 17 controls in the Builder sidebar before the chart (2 selects, 7 chart buttons, 3 to 6 segment buttons) and then 4 dashed toggles, 9 dashed selects and a period pair, all looking alike. Nothing says that (a) the first block chooses *what to count* and the second block chooses *which jobs are counted*, (b) several values in one filter mean "any of", different filters mean "all of", (c) the numbers in brackets are not the current result. The Overview has the same filters in a different order, with different words ("+ Only", "From/to"), so what the user learns on one page does not carry over to the other.

## 2. Findings, ordered by impact

Severity: P1 users will misread or get stuck, P2 slows them, P3 polish.

| # | P | Where | What is unclear | Why |
|---|---|---|---|---|
| 1 | P1 | Builder: block order | Filters are the last block of the sidebar, below 5 numbered steps. Mobile: Filters start at y=1119, result at y=1560 (page 3705px). Steps are numbered 1-5, Filters is not, so Filters looks optional or secondary, though it changes every number. | Order is by implementation, not by task. |
| 2 | P1 | Builder: no live count | After adding a filter nothing near the filters says how many jobs are left. Only the 11px source line under the chart says "900 jobs". The Overview has the count next to the filters ("900 jobs →"). | Feedback missing at the control. |
| 3 | P1 | Both: "any" vs "all" | Two cantons = jobs in either; canton + role = both. Not stated anywhere visible; ⓘ says only "same filters as the Overview". Skills have an any/all switch, but only on the Overview (`SwitchChip` is passed as `children` there; the Builder passes none), so in the Builder `skill_match=all` is unreachable. | Hidden logic; page inconsistency. |
| 4 | P1 | Both: counts in options | "Zürich · ZH (268)", "Software Developer (133)" are counts over the whole universe (`filterOptions`), not over the current filter. After other filters the same option yields fewer. | Numbers look like a preview of the result, are not. |
| 5 | P1 | Builder: filter on the same dimension as Compare | Compare = Canton, filter Canton = Zürich: heat map still shows Aargau, Appenzell... (jobs listing several cantons), with no explanation. The Overview panels ignore their own filter (rule §1.3), the Builder does not. Same filter, two behaviours, no note. | Looks like a bug; undocumented rule. |
| 6 | P1 | "For our learners" / "Open to beginners" | Internal jargon. Meaning lives in a `title` tooltip ("Open to beginners, and German is not required above B1"), invisible on touch. The two are nested (learners ⊂ beginners) but look like independent toggles; turning both on is redundant. On the Overview KPI card "Open to beginners 100%" appears when its own filter is on (circular). | Label and rule hidden; overlapping options. |
| 7 | P2 | Builder: Compare / Split by | "Compare" suggests comparing two things; it means "count jobs per ...". 17 flat options mix dimensions (Role family, Canton), skill levels (Skill category, Skill, Tool, Programming language, Soft skill) and yes/no flags (Open to beginners, For our learners, Posted by). Skill vs Tool vs Programming language is unexplained. | Wrong verb, flat long list. |
| 8 | P2 | Builder: "Show as" | Seven chart types; Stacked, Heat map, Map are dimmed with reason only in `title` (also in the earlier critique, F4). "Stacked" is called "100% bar" in the result text and error ("A 100% bar needs two dimensions"), "Profile" is a radar chart. Clicking an unmet view lands on an empty state instead of fixing it. | Name mismatch, dead end. |
| 9 | P2 | Builder: "Count" | Appears only for trend, or bars/heat with a split; the step number then shifts from 4 to 5 ("Show"). Options "Share of row / Share of column" are matrix jargon; "row" and "column" are not named anywhere in the UI. On a 3-option segmented control in a 2-col grid it wraps (earlier critique, F8). | Control appears and disappears; vocabulary. |
| 10 | P2 | Builder: "Show" | "Show" (step 5) vs "Show as" (step 3) vs "Show jobs" (button). "Top 10/25/50" has a per-view default (25 for bars and table, 10 otherwise) that is not announced; for Profile it limits axes while series stay at 4; for Stacked/Heat it limits rows. "Most jobs / A-Z" disappears for ordered dimensions (month, experience...) with no word. | Same word three ways; per-view meaning. |
| 11 | P2 | Both: period | Builder "Created from / until", Overview "From / to"; chips say "Created from Sep 2026". "Created" is the database column; users think "posted". "Any month" in both selects is the only hint it is optional. Overview lists only months of the current demand data; Builder all months. | Name differs per page; jargon. |
| 12 | P2 | Overview: "+ Only" | Placeholder "+ Only" opens "Open to beginners / For our learners / Direct employers only / Hide stale postings". "Only" + "Hide stale postings" contradict each other; the label says nothing about what is inside. | Cryptic label; mixed polarity. |
| 13 | P2 | Both: flag wording | Four flags, three polarities: "Direct employers only" (keep), "Hide stale postings" (remove), chip "No stale postings". "Stale" = created more than 365 days before the as-of date, only in `title`. Recruiting agencies are never named in the label. | Inconsistent verbs; rule hidden. |
| 14 | P2 | Builder: nine "+" selects | Nine dashed pills of equal weight, 138px wide, in a 2-col grid; "Skill or tool" here, "Skill" + "Tool" in Compare; "Experience" here, "Experience asked" in Compare. Role family narrows Occupation (occupations follow selected families) but this is invisible. Placeholder stays "+ Canton" after choosing, so the chosen value shows only as a chip further up. | Too many equal options; vocabulary drift. |
| 15 | P2 | Builder: Quick questions | A preset replaces the whole URL, so active filters vanish silently when one is clicked (`url(BUILDER_PATH, question.query)`). Presets that set a filter (entry=1, reach=1, role=...) show it only as a chip afterwards. | Surprise state change. |
| 16 | P3 | Both: chip row | "Clear all" sits between the active chips and the inactive dashed toggles on the Builder, so it reads as one of the toggles. Chips: on the Overview flags have no group label, values do ("Canton Zürich") - fine, but the chip tells nothing about *how* flags combine. | Placement. |
| 17 | P3 | Overview: "Skills any of them" chip | Appears only with 2+ skills; ⇄ icon, same look as a removable ✕ chip; reads "Skills: any of them". | Looks like a filter, is a mode switch. |
| 18 | P3 | Overview: bar and panels | Skill, language, experience, education, soft skill filters exist only as panel clicks; nowhere says "click a bar to filter". Panel switches (Skill areas / Soft skills, Programming languages / Tools, Combinations / German levels, 3 / 6 months, employers incl. agencies) survive "Clear all" by design, invisibly. | Discoverability. |
| 19 | P3 | Overview: job count link | "900 jobs →" looks like a label; it opens the Jobs list. Mobile: not sticky, the filter bar uses about 400px before the first KPI card. | Affordance. |
| 20 | P3 | Empty state | "No jobs match these filters. Remove a filter to see more." names no filter. | Missed shortcut. |

## 3. Per control: what to change

### Builder: "What to count" block

| Control | Now | Rewrite |
|---|---|---|
| Block heading | none; steps 1-5 | Heading **"Count jobs by"** over steps 1-2; "Chart" over 3; "Filters" gets its own heading with a live count. Drop the numbering (it shifts) or keep 1-2-3 only. |
| 1 Compare (select, default Role family) | "Compare" | Label **"Count jobs by"**; helper under it: "One bar per {value}". Group the 17 options with optgroups: **Role & employer** (Role family, Occupation, Employer, Posted by) · **Place & time** (Canton, Month created) · **Skills** (Skill category, Skill, Tool, Programming language, Soft skill) · **Requirements** (Language, Language combination, Experience required, Education required) · **Beginner fit** (Open to beginners, For our learners). Rename "Experience asked" → "Experience required", "Education asked" → "Education required", "Posted by" → "Posted by (agency or direct)". |
| 2 Split by (select, default Nothing, tag "optional") | "Split by optional / Nothing" | Label **"Then break down by"**, default option **"No breakdown"**. Helper only when empty: "Add a second dimension to compare groups". Same optgroups as above. |
| 3 Show as (7 buttons) | "Show as" | Label **"Chart"**. Rename Stacked → **"100% bars"**, Profile → **"Radar"**. Unmet buttons: `aria-disabled`, and a visible one-line hint under the group while unmet: "100% bars and Heat map need a breakdown. Map needs Count jobs by = Canton." Better still: clicking an unmet view applies the fix (Map sets Compare = Canton; Heat map and 100% bars with no split open the Split by select). |
| 4 Count (segmented, conditional) | "Share of row / column" | Label **"Numbers"**. Name the axes dynamically: **Jobs · % of each {role family} · % of each {canton}**; for trend: **Jobs · % of the month**. Always render the control, disabled with a hint ("Jobs only for this chart") instead of vanishing. |
| 5 Show (Top N + sort) | "Show / Top 10 25 50 / Most jobs A-Z" | Split into **"Groups shown"**: Top 10 · 25 · 50, and **"Order"**: Most jobs · A-Z. Helper: "The CSV always has every group." Show A-Z disabled with "Months are always in date order" for ordered dimensions. |

### Builder: Filters block (move it above or beside the chart controls)

Proposed hierarchy is in section 4. Wording:

| Control | Now | Rewrite |
|---|---|---|
| Heading | "Filters ⓘ" | **"Which jobs"** with live count right of it: **"133 of 900 jobs"**; helper line (always visible, 12px, not in ⓘ): "Several values in one filter = any of them. Different filters = all of them." |
| Empty state | "None: every IT job counts." | Keep, it is good. Add count: "No filters: all 900 IT jobs." |
| Open to beginners + For our learners | two independent dashed pills | One **segmented "Experience level"**: *All jobs · Open to beginners · Beginner-friendly and German up to B1*. Chip text when on: "Open to beginners" / "Learner-friendly (German up to B1)". Helper visible, not `title`. Removes the redundant combination. |
| Direct employers only | pill | Rename **"Hide recruitment agencies"** (same polarity as the next one). Chip: "Agencies hidden". |
| Hide stale postings | pill; chip "No stale postings" | **"Hide postings older than a year"**; chip "Older postings hidden". Say the date base in the helper ("as of 14 Dec 2026"). |
| Nine "+" selects | equal dashed pills | Primary row: **Canton, Role family, Skill or tool, Period** (see section 4). Under a **"More filters ▾"** disclosure: Occupation, Employer, Soft skill, Language, Experience required, Education required, the two switches above. Disclosure label shows a count when something inside is on: "More filters (2)". |
| Option counts "(268)" | whole-universe counts | Either drop them, or show them for the current filter ("(31 in this selection)"). If kept: header text in the option list "Jobs in all data". |
| Period "Created from / until" | two selects | **"Posted between"** [Any month] **and** [Any month]; one chip "Posted Sep 2026 – Dec 2026". Same words on the Overview. |
| Clear all | between chips and toggles | At the far right of the chip row, always the last item, separated from the "+" controls. |
| Skill any/all | Overview only | Show the switch in the Builder too, as a visible two-option segmented control **"Skills: match any · match all"**, only when 2+ skills are chosen. |
| Same-dimension note | nothing | When a filter is on the dimension in Compare/Split: one line under the chart title "You count cantons and filter to Zürich: only jobs that list Zürich are counted (some also list other cantons). [Remove filter]". |

### Builder: other

| Control | Rewrite |
|---|---|
| Quick questions | Rename section **"Start from a question"**; show 4 to 5 and the rest under "More questions" (also earlier critique F7). Add a note when active filters exist: "Starting a question clears your filters" or, better, keep the filters and say "Keeping your filters" (decide per question: those that set their own filter, like beginners or role, replace; the rest keep). |
| Show jobs / CSV / Copy link | "Show jobs" opens the list for the *filters only*, not for the chart's grouping: label **"Show these 133 jobs"**; the chart's groups are not carried. Fine, but say it. |
| Empty state | "No jobs match. Remove [Canton: Zürich] [Open to beginners]" with the chips as links. |

### Overview filter bar

| Control | Now | Rewrite |
|---|---|---|
| "+ Canton / + Role family / + Occupation / + Employer" | four dashed selects | Keep as the primary row (they are the right four). Rename placeholders to the question they answer: **"Canton"**, **"Role"**, **"Occupation"**, **"Employer"** with a dropdown arrow, no "+" (the "+" reads like an add button for a new chip row; it is a menu). |
| "+ Only" | cryptic | **"More filters"** (menu): Experience level (the segmented pair above), Hide agencies, Hide old postings, plus the Builder's extra selects (Skill, Soft skill, Language, Experience, Education) so the two pages offer the same set. |
| From / to | "From [Any month] to [Any month]" | **"Posted [Any month] to [Any month]"**, same as the Builder. |
| "900 jobs →" | looks like text | **"Show 900 jobs"** as a text link with the arrow; keep sticky on desktop, make it the last element on mobile. |
| Chips | "Created from Sep 2026" | "Posted from Sep 2026". Flags get a group label like the others ("Level: Open to beginners"). |
| "Skills any of them ⇄" | looks like a filter | Move beside the chips as **"Skills: match any / all"** segmented control; the ⇄ icon removed. |
| KPI cards | "Open to beginners 100%" when filter on | When the card's own filter is on, show **"Filter on"** or hide the percentage; do not show a figure that is true by construction. |
| Panel clicks | no hint | One-line helper under the filter bar for first-time visitors (dismissible): "Click any bar, row or map area to filter the whole page." |
| Mobile | filter bar ~400px | Collapse to one **"Filters (n)"** button that opens a sheet; chips stay visible under it. |

## 4. Proposed information hierarchy of the filter area

Same on Builder and Overview (the Builder shows it in the sidebar, the Overview in the bar):

1. **Answer line (always visible):** "133 of 900 jobs" + **Clear all** when something is on.
2. **Active chips**, each "Group: value ✕", flags included.
3. **Primary filters (always visible, 4):** Canton · Role family · Skill or tool · Posted period. These are the questions the quick questions and the Overview panels already ask.
4. **Experience level (always visible, 1 segmented):** All · Open to beginners · Beginner-friendly + German up to B1. It is the product's central idea, so it gets a labelled control, not a dashed pill.
5. **More filters (disclosure, count badge):** Occupation, Employer, Soft skill, Language, Experience required, Education required, Hide agencies, Hide old postings, skill match any/all.
6. **Helper (one line, visible):** "Several values in one filter: any of them. Different filters: all of them."

On the Builder the order in the sidebar: *Which jobs* (items 1-6) first, then *Count jobs by / Then break down by / Chart / Numbers / Groups shown*. Reason: filters answer "which jobs", the chart controls answer "how to display"; the first changes the data. On mobile put both inside one collapsible "Edit question" summary bar so the result is visible at once.

Defaults to keep: no filters, Count jobs by Role family, no breakdown, Bars, Top 25. Defaults to change: show the "Numbers" control disabled instead of hidden; keep Top by view but announce it ("Top 25 for bars, 10 for other charts" in the helper).

## 5. What can be removed

- Numbered steps (they shift 4 → 5 and make Filters look un-numbered, so optional).
- The ⓘ on "Filters" ("same filters as the Overview...") once the helper line exists.
- "Skill or tool" duplicate of Compare options: keep one name per concept across both areas.
- The Overview flag duplication (chip, "+ Only" option, KPI card tint): keep chip + one menu entry.

## 6. Suggested order of work

1. Words only (1 hour, no layout): items 7, 11, 12, 13, "Numbers" labels, "Chart" names, "Posted" period.
2. Live count and the any/all helper line, skill-match switch in the Builder (items 2, 3).
3. Experience-level segmented control replacing the two flags (6).
4. Reorder the Builder sidebar and add "More filters" (1, 14).
5. Same-dimension note, option counts, quick-question behaviour (4, 5, 15).
6. Mobile collapse (Builder "Edit question", Overview "Filters (n)").

Overlaps with the earlier critique (not repeated): F4 unavailable views, F7 ten chips, F8 Count wrapping, F11 ⓘ target size, F12 step names.

## 7. Proposed structure from scratch (scope change: rethink, not tweak)

Principle: a first-time user has one job in the Builder, "get an answer about jobs". Today they meet 17 controls in implementation order. Redesign around three questions, asked in this order, with everything else behind a door.

### 7.1 What is truly needed

| Question the user has | Control | Keep as |
|---|---|---|
| What do I want to know? | A question | **Start from a question** (the 10 presets, cut to 5) as the entry point, not a side list |
| How are jobs grouped? | Count jobs by (one dimension) | Select, grouped options |
| Which jobs count? | Canton, Role, Skill, Period, Beginner fit | Always-visible filters (5) |
| How do I see it? | Chart | Smart default; manual override only |

That is **4 groups, about 9 visible controls**, against 30+ today (2 selects, 7 chart buttons, up to 6 count/top/order buttons, 4 flags, 9 add-selects, 2 period selects, plus 10 quick chips).

### 7.2 Delete, merge, default

| Today | Decision | Why |
|---|---|---|
| Numbered steps 1-5 | **Delete** | Shift, imply a wizard, filters unnumbered. Use headings. |
| Split by | **Merge into one "Count jobs by" row** with an optional "and by" second field shown only after the first is chosen | Hides the advanced half until needed; default is one dimension. |
| Show as (7 chart types) | **Default automatically, show 3**: Bars, Heat map, Trend. Map, Radar, 100% bars, Table move under "More charts". Pick the default from the data: one dimension → Bars; two → Heat map; Month → Trend; Canton → Map offered as a chip. | Three of seven are unavailable at any time. Auto-choice removes the dead-end clicks. |
| Table (as a chart type) and the second Table panel | **Delete the chart type**; keep one collapsed "Show table" under the chart | Same data twice. |
| Count (Jobs / % of row / % of column) | **Default to Jobs; move to a "Numbers" menu on the chart** (Jobs · % of each X · % of each Y) only for heat map and trend | Rarely needed on the first visit; the jargon is the cost. |
| Show (Top 10/25/50) | **Remove from the sidebar.** Chart shows a sensible number and a "Show all N" link (bars already do this). Top N lives with the table/CSV. | Per-view defaults and meanings are impossible to explain in a label. |
| Order (Most jobs / A-Z) | **Delete**; always largest first. A-Z via column sort in the table. | Vanishes for ordered dimensions anyway. |
| Open to beginners + For our learners | **Merge into one "Experience level" segmented control** (All · Open to beginners · Beginner + German up to B1) | Nested options; the product's core idea. |
| Direct employers only, Hide stale postings | **Move under "More filters"**; **default stale to hidden?** Decide with the data owner: if old postings are noise for nearly everyone, make "include old postings" the opt-in | A default that is right for 90% of users removes a control. |
| Soft skill, Language, Experience, Education, Occupation, Employer selects | **Move under "More filters"** (6 of the 9 add-selects) | Used for specific questions; the Overview panels already set them by click. |
| "Skill or tool" + Compare's Skill/Tool/Programming language/Skill category | **One "Skill" filter** (search box with categories, tools under their skill); in Count-by keep Skill and Programming language, **delete "Skill category" and "Tool" as separate entries** or move to a "Skills" submenu | Four names for one idea. |
| Language combination, Posted by, Open to beginners, For our learners as Count-by options | **Move to a "Advanced dimensions" optgroup** at the end | Yes/no flags are poor chart dimensions. |
| Clear all + individual ✕ | **Keep** both | Good as is. |
| ⓘ on Filters | **Delete** after the helper line exists | Caveat belongs in view. |
| 10 quick questions | **Cut to 5**, shown as the first thing and as the empty-state of the page; 5 more under "More questions" | Ten equal chips on mobile push the result 1500px down. |
| Show jobs / CSV / Copy link | **Show jobs** primary; CSV and Copy link become one "Export / Share" menu | (earlier critique F5) |

### 7.3 First-time order of encounter (desktop and mobile)

1. **"What do you want to know?"** five question cards (or chips). One click gives a full answer: chart, headline, "133 of 900 jobs".
2. **The answer**, with its one-sentence caption of what is counted.
3. **"Change it":** a single line of editable sentence-style controls: *Count jobs* **by Role family** *[and by Canton]* *as* **Heat map**. Editing a word opens its select. This replaces the 5-step sidebar.
4. **"Which jobs?":** live count, 5 filters (Canton, Role, Skill, Posted period, Experience level), then "More filters (n)".
5. **Advanced:** More charts, Numbers (% of row/column), Top N, table, export.

On mobile steps 3 and 4 collapse into one sheet opened by an **"Edit question"** bar that states the current question and filter count ("Role family × Canton · 2 filters"), so the result is on screen at 375px without scrolling.

### 7.4 Sentence-style question as the core idea

Replace Compare / Split by / Show as with one readable line, which fixes the vocabulary problem at once:

> Count **jobs** by **[Role family ▾]**, split by **[Canton ▾]**, shown as **[Heat map ▾]**

Each bracket is a select. Unavailable combinations are not offered (no Heat map until a split exists; Map appears when Canton is chosen), so no dimmed buttons and no tooltips are needed. The same sentence is the page title and the CSV name.

### 7.5 Overview, same logic

- Keep the sticky bar but make it **5 visible items + More filters**: Canton, Role, Skill, Posted period, Experience level; the live "900 jobs" link last.
- **Delete "+ Only"** (its contents move into More filters and the Experience-level control).
- **Delete the KPI-card tint-as-toggle** or make it an explicit chip; one way to set each filter.
- Panel-level view switches (Skill areas/Soft skills etc.) stay inside their panels, labelled as views, not filters.

### 7.6 Net result

| | Today | Proposed |
|---|---|---|
| Builder controls visible at first sight | about 30 | about 9 |
| Chart type buttons | 7 (3 often dead) | 3 + menu, auto default |
| Add-filter selects | 9 | 4 + Experience level, rest in More filters |
| Quick questions | 10 | 5 (+ more) |
| Steps/numbering | 5 | none |
| Words used for "show/count" | Compare, Split by, Show as, Count, Show, Show jobs | one sentence + "Show jobs" |

Open decisions for the product owner: (a) default for old postings; (b) whether Skill category and Tool stay as Count-by options; (c) whether Experience level really replaces both flags in staff workflows (Powercoders learners vs general market); (d) whether the sentence-style line is acceptable for the app's visual language. Not tested with users; recommend a 5-person first-use test on the 5 preset questions before building.
