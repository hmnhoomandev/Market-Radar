# Market Radar: AI Radar plan (its own page, three modes, voice)

On 2026-12-10 Human merged `feature/restructure` into `main` (PR #1). The user then asked for a new branch, `feature/ai-radar`, to make AI Radar better and to add voice. This replaces phase D ("voice") of [insights-plan.md](insights-plan.md).

What the user asked for:

- voice for everyone, guests included, as well as text;
- the question limits only for guests, none for Powercoders staff;
- an interface that is easier to use;
- an assistant that does not only give dry numbers, but shows the charts the site already has and talks about them;
- the "grain world" from the team's hackathon project (`HackPowercoder`), where each grain is a unit and the picture rearranges itself while a voice speaks.

Claude built a clickable prototype with two variants on the demo data: grains, and a tour through the real pages. It lives outside the repository, on the user's Claude canvas. The user then decided the points marked *user* below. Decisions marked *Claude* were taken on the user's behalf; the user reviews them.

## 1. What the review found

- The side panel covers the right part of the page, so the chart it talks about is hidden.
- The answer appears at once after 4–6 seconds; until then only status lines show.
- The figures under an answer are small bars, numbers, a line or a table. The site's own charts (the canton map, the heat map, the profile) cannot be shown.
- Nothing suggests what to ask next, and the panel does not say which filter "here" means.
- A question costs about $0.0015 and takes about 5 s with `anthropic/claude-haiku-5.5`.

## 2. Decisions

| # | Decision | By |
|---|---|---|
| E1 | **AI Radar gets its own page, `/radar`, with an item in the sidebar.** The AI Radar button on the other pages opens that page; the side panel goes away. The button opens it in the same browser tab and passes the page the user came from (E6). | user, details Claude |
| E2 | **Three modes, picked in a small menu at the top of the chat:**<br>• *Tour*: AI Radar leads through the site; while it speaks, it shows a real page and highlights the card, canton or bar it names;<br>• *Grains*: the answer as an animated story, one grain per job;<br>• *Chat*: text answers with the small charts, as today.<br>A setting turns the spoken answer on or off. The choice is remembered in the browser. | user, details Claude |
| E3 | **Voice through ElevenLabs.** Questions by voice: Scribe v3 speech-to-text. Answers spoken with `eleven_v4_turbo`, which the user knows and prefers (cheaper, good quality, 90+ languages). Guests and staff both get voice. The key has about 80,000 credits that run out in two months, so quality comes before saving credits.<br>*Claude, in step 4:* guests share 10,000 spoken characters a day (`RADAR_VOICE_DAILY_CHARACTERS`, about 10 to 15 answers), so one busy visitor cannot use up the credits; after that the answers stay in text. Staff are not counted. The default voice is "George" (`JBFqnCBsd6RMkjVDRZzb`).<br>*User, after step 5:* visitors pick the voice themselves in the settings, after hearing a short sample. *Claude chose the six:* Sarah, Alice and Matilda (female), George, Brian and Daniel (male), all ElevenLabs default voices that speak the 90+ languages (`lib/voice/voices.ts`). | user, budget and voices Claude |
| E4 | **Limits only for guests:** 20 questions an hour per visitor and 300 a day for all guests together. A spoken question counts as one question. Signed-in staff have no limit. Claude advises a spending limit on the OpenRouter key itself, in case a bug loops. | user, advice Claude |
| E5 | **The page layout:** the chat on the left (about 420 px), the stage on the right.<br>• *Tour*: the stage shows a page of the site in a frame without the menu.<br>• *Grains*: the stage is a canvas.<br>• *Chat*: no stage; the chat uses the full width.<br>On a phone the stage sits on top (about 45% of the height) and the chat below. | Claude |
| E6 | **"Here" is the page the user came from.** The button sends it as `/radar?from=/?canton=ZH`. A chip above the input shows it ("Here: Overview · Zürich") and can be removed. | Claude |
| E7 | **How a shown answer is made.** The model calls the data tools as today. In Tour and Grains it then answers with a script through a `present` tool:<br>• up to 6 steps;<br>• each step has one sentence, what to show (a view and its targets, or a grain scene), and up to 2 cue words that trigger highlights;<br>• 2–3 follow-up questions.<br>Code checks the script before anything is shown:<br>• every number must appear in a tool result of this question;<br>• every cue word must be in its sentence;<br>• every view and target must exist.<br>If the check fails, the model gets one retry with the errors; after that the answer falls back to plain text. The idea and the checks come from HackPowercoder's director (`lib/director/validate.ts`). | Claude |
| E8 | **Speech is made on the server, inside the answer stream.** After the text, the server makes one ElevenLabs call with word timings (`/with-timestamps`) and sends the audio and the timings as one more event. The browser never sends text to be spoken, so nobody can use the route to spend credits. Highlights fire at the start of their word. Without audio (voice off, or an error) the times are estimated from the text. | Claude |
| E9 | **Voice input is push-to-talk:** click to start, click to stop, 30 s at most. The recording (webm/opus) goes through our route `/api/radar/transcribe` to Scribe v3. The text then appears as the question and is sent. A line next to the microphone says that ElevenLabs transcribes the voice: zero retention is for enterprise customers only, so ElevenLabs keeps audio and text by default. | Claude |
| E10 | **Grains.** One grain is one job of the selection (900 demo jobs, 286 real ones; above 3,000 jobs a grain stands for several).<br>• The page loads the selection's jobs as short records: canton, role family, open to beginners, German level, remote, month, skills, and the title for the hover tip.<br>• Scenes: all jobs, map, groups by one attribute, a skill lit up, months, and two selections side by side.<br>• The engine comes from HackPowercoder (`client/world`), adapted.<br>• The numbers spoken come from the tools; the grains are counted in the browser from the same jobs. A test checks that both agree. | Claude |
| E11 | **Tour targets.** Pages mark what can be highlighted with `data-radar` attributes:<br>• key figure and insight cards;<br>• panels;<br>• cantons on the map;<br>• bar rows;<br>• the Builder chart.<br>The frame shows the same site with `?embed=1` (no sidebar, no button). The stage scrolls to the target and draws a spotlight over the frame. Views: the Overview and the Builder with any filter, the job list, and a saved report. | Claude |
| E12 | **The extras in this round:**<br>• the spoken word is highlighted in the text, like karaoke;<br>• "Stop", and a new question stops the answer in progress;<br>• follow-up questions as buttons;<br>• "Tell me about this selection", a story about the page's filter in one click;<br>• in Grains, a grain shows its job on hover and opens it on click.<br>Later: "continue where you stopped" after an interruption. A choice of voices came early, at the user's request (E3). | Claude |
| E13 | **Unchanged:**<br>• AI calls go through OpenRouter with `data_collection: deny`;<br>• posting texts and job titles never go to the model;<br>• guests see only the demo data.<br>Job titles reach the browser for the grain tips only for data the user may already see. | Claude |
| E15 | **Precise, useful answers (user request, 2026-12-10).**<br>• The system prompt is rewritten. The first sentence answers the question with its key number and base. One to three facts back it up, then a caveat where the data needs one. A last sentence may say what it means for Powercoders learners, but only from the numbers given.<br>• The prompt lists what the data covers (roles, occupations, cantons, employers, languages and levels, skills, experience, education, remote work, workload, months) and what it does not: salaries, applications, hiring outcomes, the future. Questions outside it get a short "the data does not say", followed by what it can say instead.<br>• Clearer tool descriptions, so the model picks the right tool and filter.<br>• A check in code for every answer in every mode: each number must appear in a tool result of this question, rounded as the app rounds. If it fails, the model gets one round to correct the answer; if that fails too, the answer says that a number could not be checked.<br>• An evaluation of about 25 questions on the demo data, in Russian, German and English: counts, shares, comparisons, trends, employers, what to learn, and questions the data cannot answer (salary, forecast, legal advice). It checks that the numbers are grounded, the language is right and refusals are honest. It runs before and after the changes, and compares `anthropic/claude-haiku-5.5` with `anthropic/claude-sonnet-5.5`. Claude picks the model on accuracy first, then speed and cost, and records the results. | user, details Claude |
| E14 | **The text streams.** In Chat mode the answer appears as the model writes it. In Tour and Grains the text and the voice start together once the script has passed the checks. | Claude |

## 3. Steps (run in a row; each ends with the checks and a local commit)

| Step | What | Status |
|---|---|---|
| 1 | **This plan** and a mockup of the `/radar` page (on the user's canvas, next to the prototype). | ✅ |
| 2 | **Limits:** no limit for staff; 20 an hour and 300 a day for guests; tests. Staff questions do not use up the guests' day. | ✅ |
| 3 | **The page:**<br>• `/radar` with the sidebar item and the chat moved from the panel to the page (Chat mode);<br>• the mode menu and the settings, kept in the browser;<br>• the "here" chip;<br>• the button opens the page with `from`, and the side panel is removed;<br>• the text streams (E14). | ✅ |
| 4 | **Voice:**<br>• the ElevenLabs client, ported from HackPowercoder `lib/elevenlabs.ts`;<br>• `/api/radar/transcribe` with the guest limit;<br>• speech with word timings in the answer stream;<br>• microphone, playback, karaoke text and Stop;<br>• tests with a fake ElevenLabs;<br>• a choice between two or three voices by listening, in Russian, German and English;<br>• after step 5, at the user's request: six voices to pick from in the settings, each with a sample (`npm run voice-samples` makes them). | ✅ |
| 5 | **Answer quality (E15):**<br>• the evaluation questions and a script that runs them;<br>• the new system prompt and tool descriptions;<br>• the number check with one correction round;<br>• Haiku compared with Sonnet;<br>• results before and after, written down. | ✅ (docs/radar-eval.md) |
| 6 | **Shown answers (E7):**<br>• the `present` tool and the script format;<br>• the checks (numbers, cue words, views, targets), the retry and the fallback to text;<br>• follow-up questions;<br>• tests with a fake model. | |
| 7 | **Tour:**<br>• `?embed=1` for the pages and `data-radar` targets on the Overview, Builder and Jobs;<br>• the stage with the frame, scrolling and spotlight, driven by the cue words;<br>• "Tell me about this selection". | |
| 8 | **Grains:**<br>• the route with the selection's jobs;<br>• the engine and scenes;<br>• script steps turned into scenes;<br>• hover and click on a grain;<br>• a test that the grain counts match the tool numbers. | |
| 9 | **Checks with the real model and voice:**<br>• guest and staff, three languages, three modes, desktop and phone;<br>• docs: README, architecture, the demo script, `.env.example`;<br>• a note for Human. | |

## 4. Settings

- `ELEVENLABS_API_KEY`: in `.env.local` only. ElevenLabs keys start with `sk_`. The key ID is not the key.
- `ELEVENLABS_VOICE_ID`: the default voice, chosen in step 4; visitors can pick another of `lib/voice/voices.ts` in the settings. The key only needs text-to-speech and speech-to-text permissions; it may lack `voices_read`, so voices are set by id.
- `ELEVENLABS_MODEL`: default `eleven_v4_turbo`.
- `RADAR_HOURLY_LIMIT` and `RADAR_DAILY_LIMIT`: guests only, as above.
