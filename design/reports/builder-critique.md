# Builder critique (impeccable critique, read-only)

⚠️ DEGRADED: single-context (delegated read-only run: A and B inline, no live-server overlay, no snapshot written, `detect` not run). Evidence: source read + browser at 1440×900 and 375×812 (`/builder`, `?x=role&by=canton&view=heat`).

Health score (Nielsen, 10 scored): 1:3 2:3 3:3 4:3 5:3 6:2 7:3 8:2 9:3 10:2 = 27/40 (Acceptable, top of band).

## Verdict on the known observations
| Observation | Verdict |
|---|---|
| Results far below the fold | Desktop: **wrong**. Result panel starts at y=202 of 900 and the default bar chart is fully visible. Mobile (375×812): **true and worse**: the result starts at y=1567 (~2 screens); page is 4002px; quick chips (10, one per row) end at y=527, controls card is 991px tall. |
| Unavailable chart types look disabled, reason in a tooltip | **True.** Map, Stacked, Heat map at opacity .55 with `title` only (touch and keyboard never see it). Not marked disabled for AT. |
| Caveats hidden behind ⓘ | **True and the worse case.** Every `howWeCount` note (multi-value jobs add up to more than the total, "months = age of postings, not demand over time") lives in a 16×16px ⓘ. |
| Title names the dimension only | **True.** "Role family × canton"; no takeaway. |
| Show jobs / CSV / Copy link equal weight | **True**, same 34px white outline buttons; "Show jobs" is navigation, CSV and Copy are utilities. |
| Table duplicates chart data | **Partly.** For Bars/Heat it repeats the chart (a11y value, CSV-like). It is a second full panel pushing the page to 1923px at desktop. |
| Weak bar hover; small pale Share/Jobs labels | **Partly.** Hover = row bg #f4f5f7 + bar #a52442→#771733: visible but subtle. Column labels are 11.5px, `--faint` #667085 (≈4.8:1, passes AA, but small and light). |

## Findings (ordered)
| ID | P | H | Where | What | Fix |
|---|---|---|---|---|---|
| F1 | P1 | 8, 7 | Mobile, whole page above result | Result at y≈1570 on 375px: 10 one-per-row chips + 5-step controls come first. Changing a control means scrolling back. | Mobile: chips as a single horizontal scroll row (or collapsed "Quick questions" disclosure); controls collapse into a summary bar ("Role family × Canton · Heat map · Top 10 · Edit") that opens on tap; put result first, controls after or in a bottom sheet. |
| F2 | P1 | 1, 2 | Panel title (`title()` in page.tsx:108) | Title says what was cut, not what it shows. No takeaway ("Software Developer leads with 15% of 900 jobs"). | Keep the title as a small eyebrow/"dimension" line; add a one-sentence computed headline under it: top item + share + base (and for heat: strongest cell; for trend: direction). Generate from `table`, no new data. |
| F3 | P1 | 6, 10 | `howWeCount()` inside ⓘ | Counting caveats (multi-value overcount, month-created ≠ demand, share-of-row/column) hidden; decision-critical for Powercoders' staff reading numbers as demand. | Surface the active rule as a one-line note under the chart (next to the existing SourceLine), shown only when it applies; keep ⓘ for the long explanation. Trend always shows the "age of postings" line. |
| F4 | P1 | 6, 4 | `.views a[data-unmet]` (builder.module.css ~:155) | Unavailable views look dimmed, reason only in `title`; click leads to an empty-state message. | Show the reason inline: tiny label under the segmented control when a view is unmet ("Stacked and Heat map need a Split by"), or `aria-disabled` + a visible hint. Better: clicking Heat map with no split auto-picks a split or focuses the Split by select. |
| F5 | P2 | 8 | Result `tools` (page.tsx:86) | Show jobs, CSV, Copy link (and Save report for staff) are four equal outlined buttons in the panel head. | Make "Show jobs" the single secondary action (text + arrow, accent); fold CSV and Copy link into icon buttons with tooltips or a "Share/Export" menu. Keep Save report separate for staff. |
| F6 | P2 | 8 | Second panel "Table" (page.tsx:95) | Duplicates chart data and doubles page length. | Collapse by default behind "Show table" (Expandable exists in components); keep open for Trend where it holds all months. Keep it in DOM for AT. |
| F7 | P2 | 6, 3 | Controls order | Quick questions come before controls; controls and chips both set the same state, 10 chips > ≤4-option guideline. | Show 4–5 chips with "More questions" disclosure; group them (Roles / Skills / Places). Current chip already marks `aria-current`, keep. |
| F8 | P2 | 4, 6 | Count segmented (`.wide`) | "Share of column" wraps to a second row inside a 2-col grid (seen in screenshot): 3 options in 2 columns. | Use 3 equal columns with shorter labels ("Jobs / % of row / % of column") or stack as radio list. |
| F9 | P2 | 8 | Bar and grid columns (`.bar-head`, `.heat thead th`, `.th`) | Column labels "Share"/"Jobs" 11.5–12px, `--faint`; jobs count in `--faint` as well. | 12.5–13px, `--muted` (#475467), weight 500; right-align numbers with units in header. |
| F10 | P2 | 1, 8 | Bar hover (`a.bar-row:hover`, `style.css:227–232`) | Hover change is small on 12px-high bars. | Raise track to 14px on hover, add a 1px outline/`--soft` row tint and show "36 jobs · 27% of row" at row end; mirror in `:focus-visible`. |
| F11 | P2 | 6 | ⓘ buttons | 16×16px target (info icons ×4), below 24px AA target and far below 44px on touch. | Hit area 32–44px via padding/pseudo-element; keep glyph 16px. |
| F12 | P2 | 2 | `Compare`/`Split by` | Jargon-ish step labels; "Show" (step 4/5) vs "Show as" (3) are easy to confuse; numbering shifts (counts → 5). | Rename "Show as" → "Chart", "Show" → "Rows" ("Top 10 rows, most jobs"); keep numbers stable or drop them. |
| F13 | P3 | 8 | Heat map mobile | Truncated row labels ("IT Support / Servi…") at 128px; cell width fixed, scroll hidden (no cue). | Add a visible fade/shadow on the scroll edge; sticky first column; full label in tip. |
| F14 | P3 | 3 | Filters | "None: every IT job counts." plus 4 preset flags and 9 "+" selects; no visible "Reset all" until a chip exists. | Fine as is; consider counting active filters near the title. |
| F15 | P3 | 1 | Tips | Heat-cell tip only on hover/focus; not reachable on touch (tap navigates to jobs). | Long-press or tap-to-reveal on touch, or show value on the cell (it already does) and drop the tip's duplicates. |

Heuristic next points: H1 → 4 after F2/F10; H6 → 3 after F3/F4/F11; H8 → 3 after F1/F5/F6/F7; H10 → 3 after F3.

## Strengths
- URL holds the whole question; shareable; chips are real links (`aria-current`).
- Consistent warm-neutral palette, one accent, ramp shared by map and heat map; tabular numerals; sensible empty states.
- Source line states base and truncation ("10 largest of 16; the CSV has all").

## Personas
- Alex (power user): no keyboard shortcuts; Compare/Split selects need three clicks each; no "swap axes".
- Jordan (first-timer): "Split by", "Share of column" and "Heat map" need explaining; unavailable views give no on-page reason.
- Sam (a11y): unmet views have no `aria-disabled`; 16px ⓘ targets; heat cell tips hover-only.
- Casey (mobile): F1; action buttons at top of result, not thumb zone; 159 targets <44px.

## Not done / caveats
`impeccable detect` and the live overlay were not run (read-only run). No PRODUCT.md exists (`impeccable init` suggested). No files edited; no snapshot saved to `.impeccable/critique/`.
