# Design debt audit and proposed token set (read-only)

Scope: `app/style.css`, `app/components/*.module.css`, `app/(market)/**` and `app/(data)/**` CSS (12 files, ~3,160 lines); live app at localhost:3001 for `/`, `/builder`, `/jobs`, `/brief` (Demo data, signed out).
**Not covered live:** `/quality` and `/policy` are staff-gated (I did not sign in); they are source-only. No screenshots taken; live numbers come from a DOM script (computed font sizes, target sizes, text contrast). No repo files edited.
Method: design-ops debt audit (severity x frequency / effort) plus token-extraction thinking from design-systems:tokenize. Counts are grep counts, so they are approximate.

## Headline

The foundation is good: `:root` in `style.css` already defines colors, two radii and shadows, and the app is ~95% on `var(--*)` colors (only ~20 raw color values outside `:root`). The debt is **not colors**. It is:
1. **Type scale**: 22 distinct font sizes, with half-pixel steps (10.5, 11.5, 12.5, 13.5, 15.5) doing most of the work.
2. **Radii and spacing**: 12 different radii, and no spacing tokens at all (off-grid 5/7/9/11/13px values).
3. **Component variants re-implemented per page**: chip, card, tag, segmented control and kicker each exist 2-3 times with different values.
4. **Accessibility**: tiny tap targets, a near-invisible focus ring on form fields, and a few contrast misses.

## Evidence (numbers)

| Area | Finding |
|---|---|
| Font sizes | 22 distinct values in CSS. Top: 12.5px x58, 13px x34, 12px x23, 11.5px x19, 13.5px x8, 11px x8, 15px x6, 10px x5, 10.5px x4, 9px x1. Live: 8-9 sizes per page between 9px and 30px. |
| Weights | 400/500/600/650/700/800: six values; 650 and 800 are one-offs (Inter variable weights allow it, but nobody can name the difference). |
| Radii | `var(--radius-sm)` x16, `var(--radius)` x12, then raw 2/3/4/5/6/7/9/10px, 999px x9, 50% x10. Live `/builder` shows 7px (x20, segmented control and bar rows) next to the 8px token. |
| Spacing | No tokens. Gap/padding/margin values: 8 (x74), 6, 10, 12, 4, 16, 14, 2, 18, 11, 7, 5, 9, 13, 22, 26, 28. 14 and 18 are used 53 times combined; 5/7/9/11/13 are off any grid. |
| Raw colors | `#fff` x12, plus one-offs: `#f8e3e8` (selected bar hover, style.css:242), `#e9ecf0 / #f3f4f7` (skeleton), `#dfe7ef` and `#3b2a30` (overview map fills), `#0b0b0b` (builder.module.css:661), `#912018` (reports danger hover), `#fff1a8 / #cfe6ff` (review highlights), `rgba(165,36,66,.12)` (filters). The same 16/24/40 shadow rgba is written inline 5 times instead of using `--shadow-*`. |
| Fonts | A second family, Georgia, appears on every page (the italic "i" in `.info-dot`, style.css:179). |
| `!important` | 17 uses. 9 in `filters.module.css:96-108` fight the global `select` rule; `review.module.css:27-28` and `builder.module.css:355,532,540` fight global link rules. |
| z-index | 9 distinct values (1, 5, 10, 20, 25, 30, 40, 45, 99), no scale. |
| Breakpoints | 560 (x7), 900 (x5), 1000 (x2), 700, 650, 1100, 1180, plus min-width 561. 8 different max-widths. |
| Transitions | .12s and .15s, one .2s; no shared duration token. `prefers-reduced-motion` is handled globally (good). |
| Tap targets (live) | Interactive elements under 44px high: `/` 124 of 162, `/builder` 81 of 88, `/jobs` 29 of 54, `/brief` 24 of 24. Under 24px (WCAG 2.2 AA minimum): 29 on `/`, 22 on `/builder`, 8 on `/jobs`, 3 on `/brief`. Main causes: `.info-dot` 16x16 (on every page, 4-5 per page), text links 15-21px high, builder `a|h16` x16, Skip link 21px, "Sign in for real data" 19px. |
| Control heights | Selects 30/32/34/36px; chips 26/28/30px; buttons 26/30/34/36px; segmented 26px. At least 8 different control heights. |
| Contrast (live script) | Misses: `--faint` (#667085) on `--soft` (#fbeef1) = 4.41:1 (needs 4.5) for the "14 Dec" date on `/jobs`. "Previous" pager text is `--line-strong` on white, 1.49:1 (disabled controls are exempt, but it reads as missing, not disabled). Main text, `--muted`, `--accent` on white all pass. |

## Duplicated patterns across files

| Pattern | Where | Differences |
|---|---|---|
| Chip / pill | `filters.module.css .chip` (28px, 999px, soft red) vs `jobs.module.css .chip` (26px, **6px radius**, white) vs `.tag` in `style.css:243` (999px) and `jobs.module.css:111` (another .tag) | Same job (a small label/filter token), three shapes. Two classes named `.tag`, two named `.chip`, two `.chipTip`. |
| Card / panel | `style.css .panel` (r=12, padding 18x20, shadow-sm, white), `quality .card` (r=12, 14x16), `policy .card` (**r=8, grey card-2, no shadow**), `radar.module.css .panel` | Four "box" recipes; policy cards look different from quality cards on adjacent staff pages. |
| Segmented control | `style.css .segmented` (26px, r=7), `builder .views`, `builder .segment/.segmentSlot` | Hand-rolled copies; selected-state shadow `0 1px 2px rgba(16,24,40,.1), 0 0 0 1px var(--line)` is copy-pasted in style.css:219 and builder.module.css:152. |
| Kicker / eyebrow labels | 6 uses of `text-transform: uppercase`, with letter-spacing .04/.07/.08/.14em and sizes 9-11px | One pattern, five spellings. `.14em` on tiny text is the extreme. |
| Buttons | Global `button, .button` is **red primary by default**; `.quiet` is the opt-out | Any new unstyled `<button>` is red. Pages re-skin back to white (builder tools, filters, info-dot all reset border/background/shadow). `.danger` exists only in reports. No ghost/icon-button variant, so each page makes one. |
| Table | `style.css` tables, `builder .table`, `radar .table`, `jobs` list | Header sizes and row padding differ. |
| Empty / hint text | `.empty` (13px faint) vs per-page notes at 11.5/12/12.5 | Minor. |

## Accessibility gaps

1. **Focus ring on form fields is nearly invisible (high).** `style.css:82`: fields get `border-color: var(--accent-line)` (#f0c3ce) + `--focus-ring` (accent at 18% alpha, 3px) and `outline: none`. Border vs white is about 1.6:1 and the glow is fainter; this fails WCAG 1.4.11 (3:1) / 2.4.7 in practice. Buttons, links and summary correctly use a solid 2px accent outline (style.css:98), so fields are the odd ones out. Custom `:focus-visible` rules in `overview` (.canton), `jobs` (.origin, .chip), `builder` (.rowLink, `.heat a.cell`) also set `outline: none`; each should be checked that it replaces it with a >=3:1 indicator (I read the source; I did not tab through all of them).
2. **Touch targets (high).** See the live counts. The ⓘ (16px) is the worst offender because it holds decision-critical caveats; also the already-noted builder critique F11.
3. **Contrast (medium).** `--faint` on `--soft` fails; `--faint` sizes of 10-11.5px compound it. Bar/map ramp is data, but `--map-1` (#f6d3db) vs `--map-0` (#eef0f3) is a very small step; meaning is carried by position and label, which is acceptable.
4. **Text too small (medium).** 9px (x1), 10px (x5, live: 32 text nodes on `/`), 10.5px, 11px (24 on `/`). Min readable body text should be 12px.
5. **Disabled-looking != disabled** (already in builder-critique F4): `data-unmet` views dim to opacity .55 with no `aria-disabled`.
6. **Print and reduced-motion** are handled; good.

## Prioritized debt list (impact vs effort)

Score = severity (1-3) x reach (1-3) / effort (1-3).

| # | Item | Cat. | Sev | Reach | Effort | Score | Notes |
|---|---|---|---|---|---|---|---|
| 1 | Make field focus visible: solid 2px accent outline (or ring with >=3:1) on `input/select/textarea` | A11y | 3 | 3 | 1 | **9** | One rule in style.css:80-83. |
| 2 | Enlarge `.info-dot` hit area to >=24px (padding / `::before`), keep the 16px glyph. Drop Georgia: use Inter `600 italic` or an SVG "i" | A11y + Visual | 3 | 3 | 1 | **9** | One component, every page. |
| 3 | Adopt the type scale (below) and snap 9/10/10.5/11/11.5/12.5/13.5/15.5 to it | Visual | 2 | 3 | 2 | **3** | Mostly find/replace; biggest consistency win. Raise the 9-10px items to 11-12px. |
| 4 | Radius tokens: map 2-10px strays to `--r-sm`/`--r-md`; chips to `--r-pill` | Visual | 2 | 3 | 1 | **6** | 7px (x20 on `/builder`) -> 8px. |
| 5 | One `.chip` and one `.tag` in a shared module (drop filters/jobs duplicates; resolve the 6px vs pill choice) | Visual | 2 | 2 | 2 | **2** | Decide: filter chips are pills, jobs chips become pills too. |
| 6 | Raw colors to tokens: add `--accent-soft-hover`, `--skeleton-*`, `--shadow-pop`; `#fff` -> `--card`/`--on-accent`; `#0b0b0b` -> `--ink`; `#912018` -> `--down` dark; shadow rgba to `--shadow-*` | Impl. | 1 | 2 | 1 | **2** | ~20 lines. Safe. |
| 7 | Fix `--faint` on `--soft` (use `--muted` on tinted backgrounds) and the "Previous" pager style | A11y | 2 | 2 | 1 | **4** | Two lines. |
| 8 | Standardize control height: 32px default, 28px compact, 40px touch; selects, chips, buttons, segmented follow it | Visual | 2 | 3 | 2 | **3** | Replaces 8 heights. |
| 9 | Shared `.card` (panel recipe) used by quality, policy and radar; policy cards switch to the panel look | Visual | 2 | 2 | 2 | **2** | Staff pages first, Hooman owns policy. |
| 10 | Make plain `<button>` neutral and add `.primary`; add `.icon` and `.ghost` | Structural | 2 | 3 | 3 | **2** | Larger blast radius; requires a pass over every `<button>`. Schedule after 1-9. |
| 11 | Spacing tokens (4 / 8 / 12 / 16 / 24 / 32) and snap 5/7/9/11/13/14/18 | Visual | 1 | 3 | 3 | **1** | Do per file as pages are touched; no big-bang. |
| 12 | Kicker/eyebrow mixin: one size (11-12px), one tracking (.06em) | Visual | 1 | 2 | 1 | **2** | |
| 13 | Retire `!important` in filters (raise specificity / scope global `select` rules) | Impl. | 1 | 2 | 2 | **1** | After #8. |
| 14 | z-index scale (base 1 / sticky 10 / sidebar 20 / popover 30 / modal 40 / skip 99) | Impl. | 1 | 1 | 1 | **1** | Cosmetic risk only. |
| 15 | Breakpoints: collapse to 3 (560, 900, 1180) | Impl. | 1 | 2 | 2 | **1** | CSS custom properties cannot be used in `@media`; document the numbers instead. |
| Write-off | Review page highlight colors, reports `.danger`, print styles | - | 1 | 1 | - | - | Low traffic, staff-only; list as exceptions. |

**Quick wins (one afternoon, no visual surprises):** 1, 2, 4, 6, 7, 12, 14.
**Then:** 3, 5, 8, 9. **Structural:** 10, 11, 13, 15.

## Proposed minimal token set

Keep the existing names; the aim is to add only what is missing. Suggested home: the `:root` block in `app/style.css`.

### Colors (already there; additions marked +)
```
--paper --card --card-2 --hover            surfaces
--line --line-soft --line-strong           borders
--ink --ink-2 --muted --faint              text   (rule: --faint only on --card/--paper, never on --soft)
--accent --accent-dark --accent-deep --soft --accent-line
--up --down  + --down-dark:#912018  + --on-accent:#fff
+ --soft-hover:#f8e3e8                     selected bar/row hover
+ --skeleton-a:#e9ecf0  --skeleton-b:#f3f4f7
+ --scrim:rgba(16,24,40,.35)
--demo-*  --real-*  --map-0..5  --bar*      keep as is
```
Remove the one-offs by mapping: `#0b0b0b` to `--ink`; `#dfe7ef` / `#3b2a30` (overview map) to `--map-0` and `--ink` unless the map needs a distinct "no data" tone (then add `--map-none`).

### Type scale (6 steps, replaces 22)
| Token | Size / line | Use | Replaces |
|---|---|---|---|
| `--fs-xs` | 12px / 1.4 | captions, column labels, kickers, chips | 9, 10, 10.5, 11, 11.5, 12, 12.5 |
| `--fs-sm` | 13px / 1.45 | controls, table cells, helper text | 12.5, 13, 13.5 |
| `--fs-md` | 14px / 1.5 | body (current `body`) | 14, 15 |
| `--fs-lg` | 16px / 1.35 | panel titles (`h2`) | 15.5, 16, 17, 18 |
| `--fs-xl` | 20px / 1.25 | section / KPI labels | 20, 22 |
| `--fs-2xl` | 28px / 1.15 | page title, big KPI numbers | 24, 26, 28, 30 |

Weights: 400 body, 500 controls, 600 emphasis/buttons, 700 titles and numbers. Retire 650 and 800. Tracking: `-.02em` on `--fs-xl` and above only; `.06em` for uppercase kickers; nothing else.
Floor rule: no text under 12px. Font family: Inter only (drop Georgia).

### Spacing (4px base)
```
--sp-1: 4px   --sp-2: 8px   --sp-3: 12px   --sp-4: 16px   --sp-5: 24px   --sp-6: 32px
```
Rules: gaps and padding use these; the odd values map 5,6,7 -> 4 or 8; 9,10,11 -> 8 or 12; 13,14 -> 12 or 16; 18,20,22 -> 16 or 24. Allow 2px and 1px only for borders and segmented-control insets.
Controls: `--h-sm: 28px`, `--h-md: 32px`, `--h-lg: 40px` (touch / mobile primary actions).

### Radii (3 + pill)
```
--r-sm: 8px    inputs, buttons, segmented, chips-in-tables, small cards
--r-md: 12px   panels, cards, popovers   (today's --radius)
--r-pill: 999px   chips, tags, badges
```
Rename plan: `--radius-sm` -> `--r-sm`, `--radius` -> `--r-md` (keep old names as aliases for one release so teammates' branches do not break). 50% is left as a literal for dots and circles. Bar/track micro-radii (2-4px) stay literal inside chart modules and are documented as chart-only exceptions.

### Elevation and motion (small additions)
```
--shadow-xs --shadow-sm --shadow-md --shadow-lg        keep
+ --shadow-pop: 0 1px 2px rgba(16,24,40,.1), 0 0 0 1px var(--line)    selected segment (replaces 2 copies)
--dur-fast: .12s   --dur: .15s
--z-sticky:10  --z-sidebar:20  --z-pop:30  --z-modal:40  --z-skip:99
```

### Focus (one rule, all interactive elements)
```
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
```
`--focus-ring` stays for the optional inner glow, but must sit next to a solid border/outline, never replace one.

## Suggested adoption order (team-friendly)

1. **Tokens only (PR 1, no visual change):** add the new vars to `:root` with the old names aliased. Safe to merge into every branch.
2. **Fixes with visible gain (PR 2):** items 1, 2, 7 (focus, ⓘ hit area, contrast).
3. **Snap sweep per file, owner by owner (Builder: you; Policy/Brief: Hooman; Overview/AI Radar/Quality: Vova):** type scale, radii, spacing as each page is touched. A lint rule (stylelint `declaration-property-value-allowed-list` for `font-size`, `border-radius`) can stop regressions; optional.
4. **Shared components (PR 3):** `.chip`, `.card`, `.segmented`, `.kicker`, then the button defaults.

## Checks I did not make

- `/quality` and `/policy` live; the staff-only states (forms, tables, cards) are from source.
- Dark mode (none found), RTL, and 375px layout (builder-critique already covers mobile builder).
- No keyboard walk-through of every custom focus style; the focus-ring finding rests on source plus computed colors.
- Contrast was computed for visible text on the four pages above, not for chart fills, hover tips, or the open ⓘ popovers.
- Counts are grep-level and include print/media blocks; treat them as sizing, not exact tallies.
