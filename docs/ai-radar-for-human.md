# AI Radar: what changed on `feature/ai-radar`

For Human. This branch starts from your `main` after you merged `feature/restructure` (PR #1). Nothing is pushed yet. The plan and its decisions (E1–E15) are in `docs/radar-plan.md`; how the answers are checked is in `docs/radar-eval.md`; the demo is section 3 of `docs/demo.md`.

## What is new

- **Its own page, `/radar`**, with an item in the sidebar. The AI Radar button on every page opens it, and the filter of that page becomes "here" (a chip above the question; ✕ removes it). The side panel is gone.
- **Three modes**, picked at the top of the chat and remembered in the browser:
  - **Chat**: text answers that stream as they are written, with the figures behind them and **Open in Builder** / **Show jobs**;
  - **Tour**: the site's own pages in a frame beside the chat; while the answer is spoken, the frame scrolls to the panel each sentence names and lights the bar, canton or card;
  - **Grains**: one grain per job; the grains gather by canton, group, month or skill as the answer goes on, and each lit group has as many grains as the number spoken.
- **Voice through ElevenLabs**, for guests and staff: questions by microphone (push to talk, 30 seconds at most) and spoken answers with the word being said highlighted. Six voices to pick from in the settings, each with a sample.
- **Precise answers**: the first sentence answers with its number and base. Every number shown or spoken must appear in a tool result of the question, otherwise the model gets one round to correct it. Questions the data cannot answer (salary, forecast, permits) get "the data does not say". The answer is in the language of the question.
- **Follow-up questions** as buttons under the last answer, and **Tell me about this selection** for the page the user came from.
- **Limits only for guests**: 20 questions an hour per visitor and 300 a day for all guests together; 10,000 spoken characters a day for all guests. Staff have no limit.

## Files

- Page: `app/radar/` (the chat, `stage.tsx` for Tour, `grain-stage.tsx` and `_grains/` for Grains, `figures.tsx`).
- Routes: `app/api/radar/route.ts` (the answer stream), `app/api/radar/transcribe/route.ts` (voice to text), `app/api/radar/grains/route.ts` (the jobs behind a figure).
- Logic: `lib/radar/` (engine, tools, the number check, the script for Tour and Grains, speech, the language guess), `lib/voice/` (the ElevenLabs client and the voices), `lib/embed.ts` and `proxy.ts` (pages without the menu, for the Tour frame).
- Pages that can be shown in Tour mark their parts with `data-radar` attributes: the Overview's cards, panels and map, the Builder's charts.
- Scripts: `npm run radar-eval` (25 evaluation questions, costs about $0.04), `npm run voice-samples` (makes the samples in `public/voices/`).
- Tests: `tests/check.test.ts`, `script.test.ts`, `tour.test.ts`, `grains.test.ts`, `voice.test.ts`, `language.test.ts`, and more cases in `radar.test.ts`. They use fake models and a fake ElevenLabs, so they cost nothing.

## Settings

All in `.env.example`. New on this branch:

- `ELEVENLABS_API_KEY` (only text-to-speech and speech-to-text permissions needed), `ELEVENLABS_VOICE_ID` (the default voice), `ELEVENLABS_MODEL` (default `eleven_v4_turbo`), `RADAR_VOICE_DAILY_CHARACTERS` (default 10,000).
- `RADAR_HOURLY_LIMIT` and `RADAR_DAILY_LIMIT` now count guests only.

Without `ELEVENLABS_API_KEY` everything works in text; without `OPENROUTER_API_KEY` AI Radar does not appear.

## Decisions Claude took on the user's behalf

The user decided the page, the three modes, voice for everyone, ElevenLabs with `eleven_v4_turbo`, and limits for guests only. Claude decided the details below; the user reviews them, and you may see them differently:

- the layout (chat on the left, the stage on the right; on a phone the stage on top), and "here" as the page the user came from;
- speech is made on the server inside the answer stream, so the browser can never send its own text to be spoken and spend credits;
- the 10,000 spoken characters a day for guests, about 10 to 15 answers;
- Haiku stays the model: Sonnet was not more accurate on the evaluation and cost about 20 times as much (`docs/radar-eval.md`);
- in Grains, skills and languages (a job can have several) show as one cloud with the named group lit, not as separate groups, which would count jobs twice;
- the language of the question is guessed in code and named in the prompt, after a German question got an English answer in a real check.

## Checked with the real model and voice (step 9)

Six questions through the browser, as a guest and as staff, in Russian, German and English, in all three modes, on a desktop and a phone screen; two answers spoken by ElevenLabs. All six came with checked numbers, their figures and follow-ups; the grains and the lit rows in Tour matched the numbers spoken. Three problems were found and fixed (the language, the page scrolling away from the stage on a phone, labels blinking in Grains). Claude ran these checks, so they are a first reading, not an independent test.

## Open questions

- **ElevenLabs keeps recordings.** Zero retention is for enterprise customers only, so ElevenLabs keeps the audio and text of spoken questions by default. A line next to the microphone says so. Is that acceptable for guests, or should guests get text only?
- **Costs.** A question costs about $0.002 with Haiku; the voice uses ElevenLabs credits (about 80,000 on 2026-12-10, expiring two months later). A spending limit on the OpenRouter key protects against a bug that loops.
- **Which mode is the default.** Chat is the default now; Tour and Grains take about 10 seconds before they start, Chat shows its first words after about 3.
- **Grains on large data.** Up to 5,000 jobs are drawn, one grain each; above that the stage says how many more there are, and the lit grains no longer equal the numbers spoken. The largest selection today has 900 jobs. With a full x28 feed one grain would have to stand for several jobs (planned in E10, not built).
