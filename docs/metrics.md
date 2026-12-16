# Market Radar MVP: metric definitions

Status: agreed on 2026-12-09 (step 1 of [mvp-plan.md](mvp-plan.md)). Companion: [data-model.md](data-model.md).

This document defines the ten dashboard metrics precisely enough to implement them in `lib/metrics` and to test them against fixtures with known answers. Where it refines or departs from the plan, the point is listed in §5.

Sample figures quoted here come from the raw 357-posting x28 sample, before exclusions, and are for orientation only (D13).

## 1. Common rules

### 1.1 What is counted

- **Unit:** a *job*, one row in `radar_jobs`. The same x28 id loaded twice is the same job. Duplicates are merged into one canonical job (data-model §6).
- **Universe:** jobs that are not deleted, not a duplicate and resolved as IT (`is_it = true`). This is the SQL view `radar_universe`. Non-IT jobs and duplicates appear only on `/quality`, as exclusions with their reason.
- **Values:** every metric reads **resolved** values (data-model §4). Until AI enrichment (step 6) has run, resolved values are the x28 values.
- **As-of date:** the snapshot date of the latest ingest run, which is the latest x28 `updated` timestamp in the loaded file, as a Europe/Zurich date. For the sample it is 2026-12-01. All age rules use the as-of date, not today, so results are reproducible.
- **Months:** calendar months of `created_at` in Europe/Zurich.

### 1.2 The shared filter

One `Filter` object is parsed from URL parameters with Human's `one` and `many` helpers (`lib/analytics.ts`). Values within one parameter are combined with OR; different parameters are combined with AND. Unknown values are dropped and reported in the result's `notes`.

| Parameter | Values | A job matches when |
|---|---|---|
| `from`, `to` | `YYYY-MM` | its created month is within the range, inclusive; either end may be absent |
| `canton` | canton codes (26 plus `LI`), `unknown` | it has a location in any listed canton; `unknown` matches jobs with no location |
| `role` | role family ids | its resolved role family is listed |
| `occ` | occupation ids | its resolved occupation is listed |
| `skill` | hard-skill ids at any level | it has the skill: explicitly at any level, or inferred when the id is a category or skill. With `skill_match=all` it must have every listed skill; the default is any |
| `soft` | soft-skill ids | it has the soft skill |
| `lang` | ISO 639-1 codes | the language is among its *stated* languages (M6) |
| `langset` | a combination key such as `de+en`, or `none` | its language combination (M6) equals the key |
| `company` | company ids | it was posted by the company |
| `exp` | `0-1`, `2-3`, `4+`, `unknown` | its experience bucket (M10) is listed |
| `edu` | `none`, `vocational`, `tertiary`, `unknown` | its education bucket (M10) is listed |
| `entry` | `1` | its resolved entry-level value is true |
| `agencies` | `exclude` | it was not posted through an agency |
| `english` | `1` | its stated languages are English only |
| `degree` | `none` | its education bucket is `none` or `vocational` |

With no parameters the filter is the whole universe. Toggle defaults: entry-level only is **off** (D10), agencies are **included**. The filters for our learners and against stale postings were removed on 2026-12-16 (the user's choice: unclear).

### 1.3 Cross-filtering: the own-dimension rule

A panel ignores the filter on its own dimension and highlights the selected values instead, as Power BI does. Without this rule, clicking ZH would turn the canton map into a single canton.

It does so only while it shows every chosen value among its rows (the user's remark, 2026-12-16). A list that cannot show the choice follows the filter like any other: with a tool chosen, "Programming languages" counts the jobs that ask for that tool. So does a list with two skills that must both be met. The two lists of M10 each ignore their own filter only, and language levels (M6) ignore none.

| Panel | Ignores |
|---|---|
| M2 cantons | `canton` |
| M3 roles | `role`, `occ` (but uses a single selected family to choose the drill-down level) |
| M4 hard skills | `skill`, `skill_match` (but uses a single selected skill to choose the drill-down level) |
| M5 soft skills | `soft` |
| M6 languages | `lang`, `langset` |
| M7 employers | `company` |
| M8 demand over time | `from`, `to` |
| M9 rising and falling | `from`, `to` (it sets its own two periods) |
| M10 entry barrier | `exp`, `edu` |

M1 applies the whole filter, with the exception described under M1.

### 1.4 Result contract

Every metric function takes `(db, filter)` and returns:

```ts
type MetricResult<T> = {
  data: T;        // metric-specific rows, described per metric below
  base: number;   // jobs in the panel's universe after its filter: the denominator for shares
  source: { source: 'x28'; asOf: string; label: 'x28 test sample' };
  notes: string[]; // caveats shown in the panel footer, e.g. "13 jobs list more than 3 cantons"
};
```

Shares are fractions from 0 to 1, computed from counts. The UI rounds them to whole percent. A share whose base is 0 is `null`, never `NaN`.

### 1.5 Small numbers and rankings

- Counts are always shown. A share is shown only when its base is at least **10** (`MIN_BASE_SHARE`). Below that the panel shows counts and "base too small for %".
- Rankings show at most **15** rows (`TOP_N`), ordered by count descending, then label ascending. Catch-all rows ("Other IT", "Other professional skills") do not take a ranking slot and come after the named rows (the user's choice, 2026-12-16, replacing the earlier order by count). Remainders ("Other combinations", "not stated", "No location") always come last.
- These constants live in `lib/metrics/constants.ts`.

## 2. The ten metrics

Notation: **J** is the set of jobs matching the panel's filter after the own-dimension rule; |J| is its size and the panel's `base`.

### M1. Postings and entry-level share

- `total` = |J|.
- Entry-level counts use **J′**, the jobs matching the filter *without* `entry`:
  - `entry` = jobs in J′ with resolved entry-level true;
  - `notEntry` = false;
  - `unknown` = no value.
  - `entryShare` = `entry` / |J′|, and `unknownShare` = `unknown` / |J′|.
- Why J′: with the toggle on, "100% entry-level" says nothing. The card keeps showing the entry-level share of the wider selection.
- Data: `{ total, entry, notEntry, unknown, entryShare, unknownShare }`.
- Click: the entry-level card toggles `entry=1`.
- Test cases: all jobs unknown gives `entryShare` 0 and `unknownShare` 1; an empty result gives zeros and `null` shares; with `entry=1`, `total` equals `entry`.

### M2. Postings by canton

- For each canton *c*: n(c) = jobs in J with at least one location in *c*. Several locations in one canton count once.
- `unknown` = jobs in J with no location.
- share(c) = n(c) / |J|, using the national base, where every job counts once. Shares can therefore add up to more than 100%. When the canton counts plus `unknown` exceed |J|, the panel says so.
- `LI` (Liechtenstein, in the sample) is listed in the table but has no shape on the Swiss map.
- Notes: the number of jobs flagged `multi_region` (more than 3 distinct cantons; 13 in the sample).
- Data: `{ cantons: { code, label, count, share }[], unknown }`, including every canton with count 0, so that the map can colour all of them.
- Click: a map shape or a list row toggles that canton in `canton`.
- Test cases: a job with 52 locations, all in ZH, counts once in ZH and is not `multi_region`; a job in 18 cantons counts in each of them and is `multi_region`; a job without a location counts only in `unknown`.

### M3. Top role families

- Every job in the universe has exactly one resolved role family: one of the 15 families or "Other IT". "Non-IT" is outside the universe.
- One row per family: n(f) = jobs in J with family *f*; share(f) = n(f) / |J|.
- entryShare(f) = entry-level jobs with family *f* / n(f), subject to the small-number rule.
- The panel ignores `role` and highlights the selected families; a click on a row toggles `role`.
- Occupations (ESCO) are not offered on any page: only x28 names them, and they mostly repeat the role family. An `occ` parameter in an old address still filters.
- Data: `{ rows: { id, label, count, share, entryShare }[] }`.
- Test cases: "Other IT" comes last and takes no ranking slot; a job with JOB tags in two families counts once, in its resolved family.

### M4. Top hard skills

- Only skills of kind `hard`. Each hard skill sits in a three-level tree: category → skill → tool (data-model §2).
- has(j, s) is true when job *j* has a `radar_job_skills` row for *s* with origin `source`, `ai` or `manual`, or, when *s* is a category or skill, a row with origin `inferred`. **Tools are never inferred**: inference only goes upwards.
- share(s) = jobs in J with has(j, s) / |J|.
- required(s) = jobs in J with a row for *s* whose requirement is `required`. Inferred rows inherit the strongest requirement of the rows they come from.
- **Levels:**
  - With no single selection, the panel shows categories.
  - When exactly one hard skill is selected in `skill` and it has children, the panel shows its children: a category shows its skills, and a skill shows its tools.
  - The panel ignores `skill` for counting and highlights the selected rows.
- **Other professional skills.** ESCO hard skills that our technology catalogue does not cover (for example "Dokumentationen erstellen") sit under the category "Other professional skills". It comes after the named categories and does not take a ranking slot.
- Data: `{ level, parent, rows: { id, label, count, share, required }[] }`.
- Click: a row toggles `skill`, and the panel drills into that row.
- Test cases:
  - A job mentioning PostgreSQL and MySQL counts once under "SQL / relational databases" and once under "Databases".
  - A job mentioning only "SQL" counts at the skill and category levels and at no tool.
  - A job with PostgreSQL from both x28 and AI counts once.

### M5. Top soft skills

- Only skills of kind `soft`. share(s) = jobs in J with a row for *s* (origin `source`, `ai` or `manual`) / |J|. There is no hierarchy and no inference.
- The AI only confirms or adds soft skills (D5). A soft skill counts once per job, whatever its origins.
- Data: `{ rows: { id, label, count, share }[] }`.
- Click: a row toggles `soft`.

### M6. Spoken-language requirements

- **Stated languages** of a job are its resolved languages (data-model §4) with requirement `required` or `unknown`. A language with unknown requirement, which is every x28-only language, is treated as required. Languages that are only `preferred` are not part of the combination.
- **Combination key:** the stated language codes in the fixed order `de`, `fr`, `it`, `en`, then any others alphabetically, joined with `+` (for example `de+en`). A job with no stated language has the key `none`, shown as "no required language stated".
- Rows: jobs per combination. The 7 largest combinations are listed; the rest are grouped as "Other combinations"; `none` comes last.
- **KPI "German not required":** jobs with at least one stated language and no `de` among them / jobs with at least one stated language. Jobs with `none` are excluded from this base and shown as a count beside the KPI.
- **Language level** (German, English, French): among jobs whose stated languages include the language, the share per minimum level: A1–A2, B1, B2, C1–C2, the largest first, then level unknown. x28 levels are mapped approximately (data-model §4), and the panel says so whenever x28-derived levels are included.
- Data: `{ combinations: { key, label, count, share }[], germanNotRequired: { count, base, share }, noneStated, levels: { de, en, fr: { rows: { level, count, share }[], approximate } } }`.
- Click: a combination row sets `langset`. The KPI is not clickable in the MVP.
- Test cases:
  - x28 "Deutsch GOOD" with AI "German C1 required, English preferred" gives key `de` and German level C1–C2.
  - A job whose only language is "English preferred" gives key `none`.
  - A job with x28 "Englisch GOOD" only gives key `en` and counts as "German not required".

### M7. Top employers

- n(c) = jobs in J posted by company *c*.
- By default only jobs **not** posted through an agency are counted, so the list shows direct employers. A panel switch includes agency jobs; agency companies are then marked.
- Agency status is per job (`via_agency`): the x28 company flag, the agency list, or an agency phrase in the text (data-model §4).
- `agencyShare` = jobs in J posted through an agency / |J|. It is shown above the list, whatever the switch says. Junior sample: 67%.
- Labels are the x28 company names, grouped by company id.
- Data: `{ rows: { id, label, count, share, isAgency }[], agencyShare }`.
- Click: a row toggles `company`.

### M8. Demand over time

- **Series:** n(m) = jobs in J created in month *m*. The panel ignores `from` and `to`.
- **Range:** the 12 complete months before the as-of month, extended to cover any selected range. The as-of month itself is shown as a partial bar. Jobs created before the range are summed into one "earlier" bar (164 jobs in the raw sample were created before December 2025).
- **Change:** for the selected period P, or the last complete month when nothing is selected, Δ = n(P) − n(P′), where P′ is the period of equal length just before P. pct = Δ / n(P′), or `null` when n(P′) = 0.
- **Caveat, always in the notes:** the file is a snapshot of postings that were online on the as-of date. Older months contain only postings that are still online, so the series rises towards recent months by construction. The bars show the age of today's postings, not demand over time. A real series needs x28 history, which is an open question for x28.
- Data: `{ months: { month, count, partial }[], earlier, change: { period, previous, delta, pct } }`.
- Click: a month bar sets `from` and `to` to that month; clicking the same bar again clears them.

### M9. Rising and falling skills and roles

- **Periods:** P1 is the last N complete months before the as-of month; P0 is the N months before P1. N is 3 by default; 6 can be selected in the panel.
- For an item *x* (a role family, or a hard skill at skill level):
  - p1 = k1 / n1 and p0 = k0 / n0, where n is the number of jobs in J created in the period and k the number of those with *x*;
  - change = p1 − p0, in percentage points.
- **When an item is shown.** An item is shown only when n0 ≥ 30, n1 ≥ 30 and k0 + k1 ≥ 10, and when a two-proportion z-test gives |z| ≥ 1.96:
  - z = (p1 − p0) / √(p(1 − p)(1/n0 + 1/n1)), with p = (k0 + k1) / (n0 + n1).
  - Items that fail the test are not listed.
- **Rows:** up to 5 rising and 5 falling items per type, ordered by the size of the change.
- When a base is too small, the panel says "not enough postings in ‹P0› to compare". This is the expected result on the sample: June–August 2026 has 26 jobs.
- The M8 caveat applies even more strongly here: jobs from P0 that are still online are a biased subset.
- Data: `{ periods: { p0, p1, n0, n1 }, roles: { rising, falling }, skills: { rising, falling }, status: 'ok' | 'base-too-small' }`.
- Click: an item toggles `role` or `skill`.

### M10. Entry barrier

- **Experience bucket** from the resolved minimum experience *e*, in years:
  - `0-1` when *e* ≤ 1, which includes an explicit "no experience required";
  - `2-3` when 1 < *e* ≤ 3;
  - `4+` when *e* > 3;
  - `unknown` when there is no value.
  - Vague phrases have fixed values (data-model §4): "erste Erfahrung" counts as 1, "mehrjährige Erfahrung" as 3 and "langjährige Erfahrung" as 5.
- **Education bucket** from the resolved minimum *accepted* education level:
  - `none` when the text explicitly requires no formal qualification;
  - `vocational` for EBA or EFZ;
  - `tertiary` for HF, FH/University Bachelor, Master or PhD;
  - `unknown` when no level is stated.
- Each group of bars adds up to |J|.
- Data: `{ experience: { bucket, count, share }[], education: { bucket, count, share }[] }`.
- Click: a bar toggles `exp` or `edu`.
- Test cases: "EFZ oder Studium" counts as `vocational`, the minimum accepted; "2–5 Jahre" counts as `2-3`; a job that says nothing about experience counts as `unknown`, not `0-1`.

## 2a. Key figures, insight cards and technologies (`lib/metrics/insights.ts`)

Added after the redesign (docs/insights-plan.md I1–I7). The same filter and universe apply.

### Key figures

- **IT jobs**: |J|. **Employers**: distinct companies of J that post directly, since agencies post for clients that stay unnamed.
- **Open to beginners**: the share of J whose entry-level value is true. It ignores its own switch (the own-dimension rule), so the share stays visible when it is on.
- **Change**: the last 3 complete months before the as-of date against the 3 months before them. When a period is selected, it is compared with the period of the same length just before it.
  - Counts change in percent, and only when the earlier count is at least 10. They stay grey: older months hold only postings still online, so recent months always look stronger.
  - Shares change in percentage points, and only when both bases are at least 10. They are green or red.

### What to learn

- The base is the beginner jobs of the selection.
- Every concrete technology counts: a programming language (with SQL) or a tool, but not a method such as Scrum. Technologies the filter already asks for, and the skills above them, are left out, so a click on Python asks what to learn next to it.
- The top 3 by beginner jobs; each with its share there and the ratio to its share in all jobs of the selection ("1.4× as often").
- Fewer than 10 beginner jobs: the card says there are too few.

### Who hires beginners

The direct employers with the most beginner jobs in the selection. The `company` filter is ignored, so a selected employer still shows its place.

### Which technologies?

Programming languages (with SQL) or tools (without methods) by jobs, with the share of J and the number that require them. The `skill` filter is ignored, as in M4. The top 15 languages or 30 tools are listed.

### Builder

The Builder counts by one dimension, or by two as a cross table, under the whole filter (no own-dimension rule). "Share of row" divides a cell by all jobs of its row; "share of column" by all jobs of its column, also those with no value of the other dimension. A job with several values (cantons, skills, languages) counts once in each.

### Brief for coaches (`lib/metrics/brief.ts`)

One month of the selection (docs/insights-plan.md I12), by default the last complete month before the as-of date; a selected period stays as it is.

- **The four key figures** apply the filter with that month as the period, so J is the jobs created in the month. Each is compared with the month before, by the rules of the key figures above.
- **Roles** (top 5) and **technologies** (top 8 programming languages and tools together) come from the Builder's counts for the month; shares are of J.
- **What beginner jobs ask for** and **employers hiring beginners directly** come from the insight cards for the month. An employer's share is of the beginner jobs that employers posted themselves.
- **Skills on the rise** are M9's rising skills, over the last 3 complete months against the 3 before, whatever month is chosen; the sheet names both periods.
- The text copy carries the same numbers and the page address.

## 3. Quality measures (`/quality`)

These are not dashboard metrics, but they are defined here so that `/quality` and the evaluation script agree.

- **Mapping coverage** per x28 tag type:
  - distinct tags mapped / distinct tags;
  - tag occurrences mapped / all occurrences;
  - both split by method (exact, alias, AI, manual) and by confidence (≥ 0.8, 0.5–0.8, < 0.5).
- **Exclusions:** jobs outside the universe by reason (duplicate, non-IT, deleted), and the counts of the flags `stale`, `multi_region`, `no_location`, `via_agency` and `language_unknown`.
- **Agreement** per field (data-model §4): the share of jobs per status `agree`, `refined`, `ai_only`, `source_only`, `conflict` and `none`.
- **Spot-check accuracy** per field, separately for AI and for x28:
  - For single-value fields: accuracy = right / checked.
  - For lists such as tools and languages, the reviewer marks every extracted item right or wrong and adds the items that were missed:
    - precision = right / (right + wrong);
    - recall = right / (right + missed).
  - Each figure is shown with its *n*.
- **Issues:** open issues by kind and field.

## 4. Testing

- Every metric gets a synthetic fixture (D12) whose expected results are worked out by hand. The test cases listed under each metric are part of it.
- Tests compare exact counts. Shares are checked to 4 decimal places.
- The filter parser is tested separately: OR within a parameter, AND across parameters, unknown values dropped, and the own-dimension rule per panel.

## 5. Decisions confirmed in review

These refine or change the plan. The user accepted all of them on 2026-12-09.

1. **Universe.** Non-IT jobs and duplicates are excluded from every metric and shown only on `/quality`. The plan implied this; here it is explicit.
2. **Own-dimension rule** for cross-filtering (§1.3).
3. **New filter parameters** beyond plan §8: `soft`, `langset`, `exp` and `edu`. They are needed so that a click in every panel sets a filter.
4. **M1 entry-level share.** Its base ignores the entry-level toggle.
5. **Multi-canton figure.** The plan says that 34% of junior postings list more than 3 cantons. That figure counts *geolocations*: 68 of the 200 junior postings have more than 3 locations, but most of those locations are in a single canton (myitjob alone accounts for 22 of the 68). By distinct cantons, only 4 junior postings (13 of 357 overall) list more than 3. The `multi_region` flag is therefore defined on distinct cantons.
6. **M6.** "German not required" is computed over jobs that state at least one language. A language whose requirement is unknown counts as required.
7. **M8 and M9 survivorship.** On a snapshot, these panels show the age of current postings, not demand over time. M9 will report "not enough data" on the sample, but its logic is tested on fixtures.
8. **M9** uses a significance test instead of a fixed threshold on the change in share.
9. **Toggle defaults.** Agencies are included by default.
10. **Fixed values for vague experience phrases** (M10).

Decided in step 8 by Claude on the user's behalf (2026-12-09). These fill gaps the definitions above leave open:

11. **Panel settings in the URL.** The M7 switch is `employers=all` and the M9 period length is `trend=6`. They are not filters: they change only their own panel.
12. **Forgiving filter values.** A `+` in a URL query arrives as a space, so `exp=4 ` is read as `4+` and `langset=de en` as `de+en`. A `from` later than `to` is swapped. Unknown values are dropped and listed once, in the notes of M1, instead of in every panel. `role` accepts only IT families, `skill` only hard skills and `soft` only soft skills.
13. **M1 `base`** is |J′|, the denominator of its shares; `total` is still |J|.
14. **M3 level 2** returns the selected family with its rows, so that the panel can title itself and offer "back".
15. **M4 with a selected tool.** A tool has no children, so the panel shows its siblings, the tools of its parent skill, with the selected one highlighted.
16. **M8 with one end selected.** With only `from`, P runs from `from` to the last complete month, or is that one month when `from` is later. With only `to`, P is that month. Bars before the 12-month range are added only for a selected `from`.
