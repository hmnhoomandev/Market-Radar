# Market Radar: AI Radar refinements

On 2026-12-11 the user tried AI Radar from `feature/ai-radar` (steps 1–9 of [radar-plan.md](radar-plan.md)) and asked for the changes below. Decisions marked *user* are theirs; *Claude* marks proposals and choices made on their behalf, which the user reviews.

## 1. What the user asked for, and what the code shows

| Asked | Cause in the code (Claude's reading) |
|---|---|
| The question's text appears while speaking, with a sign near the microphone that it is listening. | The page records first, then uploads the recording to Scribe v3 and sends the text as the question. |
| Visuals on the left, chat on the right; the chat holds text only. | The chat is on the left; every answer puts its figure cards under the text. |
| Whole numbers where possible. | Tool results give shares with one decimal, and the model copies them. |
| In Tour, light what is being talked about, and only while it is talked about. | Lit rows add up within a step and the last one stays after the answer. A step has at most 2 cues. Names in another form ("Цюрихе") are lit only if the model gave the cue. |
| The named bar must be fully visible. | Rows after the 8th are hidden behind "Show all" and cannot be lit. Only the first lit row is scrolled to, and only the window scrolls. |
| Grains should show more than round clouds: horizontal bars, a map shaped like the cantons. | Cantons and groups are drawn as round clouds. |
| Less clutter; a placeholder in the input and a line about the microphone below it. | A standing "AI can be wrong" line and a note about ElevenLabs sit under the input. |

## 2. Decisions

| # | Decision | By |
|---|---|---|
| F1 | **Live dictation.** Scribe realtime over a WebSocket from the browser. The server mints a single-use token (`/api/radar/transcribe/token`; guest limit, session closed after 30 s), so the key stays on the server. The text appears in the input as it is recognised; moving bars beside the microphone show that it listens. The old record-and-upload route goes away. | user, details Claude |
| F2 | **The dictated text stays in the input** until the user sends it, so a wrong word can be fixed first. | Claude, agreed by the user |
| F3 | **Layout:** stage on the left, chat on the right, in all three modes; on a phone the stage stays on top. | user |
| F4 | **The chat holds text, Listen and follow-up buttons only.** In Chat mode the stage shows the answer's figures, larger, with their links; they appear as soon as the data is read, before the text. | user, details Claude |
| F5 | **Whole numbers.** Tool results round shares and changes to whole numbers from 1 upwards; below 1, and for ratios ("1.4 times"), one decimal stays. Rounding in the data, not only in the prompt, keeps the number check exact. | user, details Claude |
| F6 | **Highlights follow the speech:** a row lights from its word until the next named row or the end of the sentence, and nothing stays lit after the answer. | user |
| F7 | **More reliable highlights:** up to 4 cues a step; a row is also found by its number in the sentence; hidden rows are opened; the active row is scrolled fully into view, inside inner scroll areas too. | Claude |
| F8 | **Grains as horizontal bars** for groups, skills, languages, employers, what to learn and rising/falling: each bar is built of grains, and the bars are the rows of the figure. Where a job has several values it has a grain in each bar, and the stage says so. Rising and falling: two bars per skill, whose length is the share of the period and thickness the size of the period, so that periods of different size compare fairly. | user, details Claude |
| F9 | **Grains on the map fill the shape of each canton:** each canton's jobs are spread over its area, so a crowded canton looks dense. Months stay as columns; one cloud stays for the opening and the key figures. | user, details Claude |
| F10 | **Less clutter:** no disclaimer under the input; placeholder "Type your question here"; below it "Or press the microphone and ask by voice." The note that ElevenLabs processes and keeps the voice moves to the microphone's tooltip and the settings. A warning about a number that failed the check stays. | user, details Claude |
| F11 | **No "this is demo data" sentence in every answer to a guest:** the page header's "Demo data" badge says it. | Claude, agreed by the user |

## 3. Steps (each ends with the checks and a local commit)

| Step | What | Status |
|---|---|---|
| 1 | This plan and a mockup. | ✅ |
| 2 | Layout, text-only chat, figures on the stage, less clutter (F3, F4, F10, F11). | ✅ |
| 3 | Whole numbers (F5), with tests. | ✅ |
| 4 | Tour highlights and scrolling (F6, F7), with tests. | ✅ |
| 5 | Live dictation (F1, F2), with a fake ElevenLabs in tests and a short real check in Russian, German and English. The realtime docs publish no language list, so the check decides the model.<br>*Claude:* checked with three spoken test sentences: `scribe_v3_live` showed its first words after 0.5 to 0.9 s and got all three right; `scribe_v2_realtime` took 2.3 s. So `scribe_v3_live`. | ✅ |
| 6 | Grains: horizontal bars and the canton map (F8, F9), with the count test extended. | ✅ |
| 7 | A few real Haiku questions in the three modes, desktop and phone; docs updated.<br>*Claude:* five questions as a guest. Numbers were whole, highlights followed the speech, no lit row was out of view. Two faults found and fixed: names in a list ("Vaud (90), Bern (77)") stayed lit together; on a phone the stage was out of view when the answer came. One spoken Tour answer took 41 s (others 4 to 17 s) while the connection was failing; cause not known. | ✅ |

## 4. Limits that stay

- ElevenLabs keeps audio and text by default; zero retention is for enterprise customers only. Live dictation does not change that.
- Realtime speech-to-text costs about $0.22 an hour of ElevenLabs credit (their pricing page, read 2026-12-11).
