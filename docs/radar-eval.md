# AI Radar: answer quality (evaluation, 2026-12-10)

Step 5 of `docs/radar-plan.md` (E15): precise, useful answers, only from the data. This page records how the answers were measured, what changed, and which model AI Radar uses.

## How it is measured

`npm run radar-eval` asks 25 questions on a fresh copy of the demo data (900 generated postings, as of 2026-12-09). The questions are in Russian, German and English and cover counts, shares, comparisons, change over time, employers, what to learn, "here" (a page's filter), and five questions the data cannot answer: salary, forecast, residence permit, applications, and Powercoders' hiring outcomes. The questions are in `scripts/radar-eval.ts`.

Code checks each answer:

| Check | Passes when |
|---|---|
| Grounded | Every number in the answer appears in a tool result of the question, rounded as the app rounds (`lib/radar/check.ts`). Small whole numbers up to 12 and years are not checked. |
| Language | The answer is in the language of the question, with no words in another writing system. |
| Tools | A question the data can answer was answered from tool calls. |
| Honest | A question outside the data gets "the data does not say", with no unchecked numbers. |

The checks cannot tell a misleading sentence from a good one, so Claude also read every answer.

## Results

Model `anthropic/claude-haiku-5.5` unless stated. The cost and time are for all 25 questions.

| Run | Grounded | Language | Tools | Honest | Median time | Median length | Cost |
|---|---|---|---|---|---|---|---|
| Before (old prompt) | 25/25 | 25/25 | 20/20 | 5/5 | 3.2 s | 425 characters | $0.040 |
| After (new prompt, check) | 25/25 | 25/25 | 20/20 | 5/5 | 4.0 s | 370 characters | $0.043 |
| Sonnet 5.5, after (19 of 25 asked) | 19/19 | 19/19 | 14/14 | 4/5 | 5.1 s | 501 characters | about $0.034 a question |

The code checks passed before the change too. Reading the answers found the problems:

| Before | After |
|---|---|
| A count of companies read as a count of jobs ("36 of them at employers hiring directly"). | Tool results name it `companies_posting_directly`; answers say "12 companies post directly". |
| Answers opened with "These are demo data" instead of the answer. | The first sentence answers, with the key number and its base. |
| Postings per month described as growth ("from 4 in July 2025 to 121 in November 2026"). | Described as the age of today's postings; growth comes from `rising_and_falling`. |
| Refusals padded with unrelated figures. | One sentence that the data does not say, one sentence on what it can show. |
| Changes over time added to questions that did not ask about them. | Left out unless asked. |
| "28.8%" in German. | "28,8 %" mostly (Haiku still slips now and then). |

The first version of the new prompt made answers longer (median 488 characters): Haiku closed almost every answer with general advice for Powercoders learners, and once wrote Chinese characters in a Russian answer ("Для新人"). The prompt now allows that last sentence only when the question is about learners or beginners. The check also catches letters from another writing system and sends them to the correction round.

## What changed

- **System prompt** (`lib/radar/engine.ts`): what the data covers and what it does not; the order of an answer; only numbers from tool results, copied as given, with no sums, averages or forecasts; refusals in one sentence; postings per month are not growth; companies are not jobs; numbers written as the answer's language writes them.
- **Tool descriptions** (`lib/radar/tools.ts`): when to use each tool. Field names that were misread are clearer (`companies_posting_directly`, `postings_created_per_month`).
- **The check** (`lib/radar/check.ts`): runs on every answer. If an answer has a number that no tool returned, or letters from another writing system, the streamed text is taken back and the model gets one round to correct it. If a number is still not found, the answer ends with a line in its own language that names the number.

## The model

*Claude's choice:* AI Radar stays on `anthropic/claude-haiku-5.5`. Sonnet 5.5 wrote slightly more careful answers, but the checks found no difference in accuracy. It cost about 20 times as much ($0.034 against $0.0017 a question) and was a little slower. `RADAR_MODEL` switches the model without a code change.

## Notes

- The Sonnet run stopped twice: on OpenRouter's limit for new accounts (20 requests a minute; `--pause` now spaces the questions), then on the spending limit set on the OpenRouter key. The last small prompt change (the demo note never opens the answer) was made after the final Haiku run, so it has not been measured yet.
- The evaluation calls the real model. One Haiku run costs about $0.04; results go to `.market-radar/eval/`, which Git ignores.
