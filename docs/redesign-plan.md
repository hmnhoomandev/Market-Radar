# Market Radar: redesign plan

From the restructured app (`feature/restructure`, see [restructure-plan.md](restructure-plan.md)) to a calmer, more professional interface. After that come the features that build on it: Human's ideas, then an AI assistant, then voice.

Agreed with the user on 2026-12-10, after a UI review and three mockups of the Overview. The mockups and their screenshots stay outside the repository.

## 1. What the review found

- **Too much text.** Every Overview panel repeated "Source: demo data (invented postings) · as of … · base 900 jobs", although the yellow strip above already said so. There were 17 explanatory texts on one page, plus instructions such as "Click any bar, canton or month…".
- **Hard, unprofessional accents:**
  - a black key-figure card;
  - black outlines on the selected canton and on heat-map cells;
  - hover states that only brighten colours;
  - five different chip colours.
- **Long lists:** 27 cantons, 17 role families and 15 employers. The map panel filled a whole screen.
- **Repeated links:** "Open jobs →" on every Builder table row. On the posting page, an AI badge and a quote on every field.
- **Leftover controls:** an "Apply" button for the period; the Next.js dev badge over "Sign in".

## 2. Decisions

| # | Decision |
|---|---|
| V1 | **Mockup variant B**, chosen by the user:<br>• white cards on a cool light grey (`#f6f7f9`);<br>• the Inter font, served from the app itself through `next/font`, so browsers make no request to Google;<br>• the Powercoders red (`#a52442`) only for data, the current page and the selected filter;<br>• no dark fills;<br>• one hover style: a light row background, a small arrow, a soft card shadow, 150 ms. |
| V2 | **Less text.** Explanations move into an ⓘ next to the panel title, shown on hover or focus. Under each chart stays one line: the source, the date and the base. Page leads and "how to use" lines go. |
| V3 | **The data strip becomes a badge** next to the page title:<br>• amber "Demo data · Sign in for real data" for guests;<br>• green "Real data · x28 sample" for staff.<br>On hover it explains what the data is. |
| V4 | **Bars are thicker** than in the mockup (user feedback): 12 px instead of 8. |
| V5 | **The canton map uses real boundaries.** Generalized boundaries for 2026 from BFS GEOSTAT, through the `swiss-maps` package (4.7.0), turned into SVG paths and committed as a small data file with its generator script. The darker the canton, the more jobs.<br>• Large cantons show their code and job count (user request). The smallest show both on hover.<br>• Clicking a canton filters the page and dims the others.<br>• Licence: attribution "BFS GEOSTAT", non-commercial use. Claude's judgment is that Powercoders, a non-profit, using it internally fits this; **to confirm**. The attribution sits in the map's source line. |
| V6 | **Shorter lists:** the top 8 (10 for cantons), and "Show all" for the rest. The whole row is the link; the arrow appears on hover. |
| V7 | **The audience** is Powercoders staff, coaches and alumni. There are no separate tabs per audience. |
| V8 | **The assistant is called "AI Radar"**, with a radar-and-AI icon, and opens from a button on every page (user request). The button appears only once the assistant works (phase 3). |
| V9 | **Order:**<br>1. design and map;<br>2. Human's features in the new style;<br>3. AI Radar chat through OpenRouter;<br>4. voice through ElevenLabs.<br>Keys live only in `.env.local`. |

## 3. Phase 1: design and map (steps run in a row)

| Step | What | Status |
|---|---|---|
| 1 | **This plan** | ✅ |
| 2 | **Foundation:**<br>• tokens in `app/style.css`;<br>• Inter through `next/font`;<br>• the sidebar in the new style;<br>• the data badge in the page head instead of the strip;<br>• shared parts: Panel with ⓘ and source line, ranked bars with "Show all", segmented switch, buttons, the ⓘ tip;<br>• the dev badge moved off the sidebar. | ✅ |
| 3 | **Overview:**<br>• filter bar without "Apply";<br>• five equal key figures, the first with a small monthly line;<br>• the canton map;<br>• panels in pairs of similar height: roles with skills, languages with employers, the demand chart across, beginners with rising or falling;<br>• two-part panels (experience or education, combinations or German level) get a switch.<br>Generator: `scripts/canton-map.ts` → `lib/geo/cantons.json`. | ✅ |
| 4 | **Builder** in the new style:<br>• quick questions as chips;<br>• whole-row table links;<br>• the heat map in the map's colours, without black outlines;<br>• thicker bars. | ✅ |
| 5 | **Jobs and the posting page:**<br>• neutral chips;<br>• one small origin label per value, with the quote on hover or when unfolded;<br>• the selected posting stays in view while the list scrolls. | ✅ |
| 6 | **Quality, sign-in, settings, not-found, loading;** a pass on phones. | ✅ |
| 7 | **Checks and screenshots;** `docs/demo.md`, `docs/architecture.md` and the README updated. | ✅ |

**Every step:**
- run lint, typecheck, tests and build;
- check in the browser, as guest and as staff, on desktop and phone;
- make a local commit.

**Rules from the restructure plan still hold:**
- nothing is pushed without the user's permission;
- x28 data never goes into Git;
- the demo data stays generated.

## 4. Later phases (scope agreed at the start of each)

After phase 1 the user asked for more insights first; the order and the steps are now in [insights-plan.md](insights-plan.md): phase A (insights), phase B (Human's features below), phase C (AI Radar), phase D (voice).

**Phase 2: Human's features in the new style.** Candidates, from R8 of the restructure plan:
- saved reports (a named Builder question, listed for staff);
- people and policy context from public statistics: BFS wages and employment, SECO job seekers, SEM;
- digests for coaches;
- supplier file intake.

Claude proposes saved reports first, then public statistics.

**Phase 3: AI Radar:**
- a chat panel that opens from the button on every page;
- the model is reached through OpenRouter, with `data_collection: deny` (D4);
- it answers by calling the same metric functions as the charts (`lib/metrics`), never from posting texts;
- each answer gives the numbers, small charts and links to the Builder or the job list, so every figure can be checked;
- guests get answers from the demo data, staff from the real data;
- a limit per session keeps the cost known;
- answers come in the language of the question.

The details were agreed with the user on 2026-12-10; the decisions and steps are in [insights-plan.md](insights-plan.md), phase C (I14–I21).

**Phase 4: voice:**
- ElevenLabs speech-to-text for questions and text-to-speech for answers, inside the AI Radar panel;
- the key goes into `.env.local` (`ELEVENLABS_API_KEY`) only.
