# TechMap: getting real data (plan)

Status: proposed by Claude on 2026-12-14. Facts below come from the provider's own pages (jobdatafeeds.com,
api.techmap.io); RapidAPI's pages gave nothing readable.

## Where we are

- The key is in `.env.local`. One probe request (2026-12-14) answered **HTTP 403 "You are not subscribed to this
  API"**: the account has no plan for `daily-international-job-postings.p.rapidapi.com`. Nothing was received or stored.
- **To do by the user:** on RapidAPI, open
  https://rapidapi.com/techmap-io-techmap-io-default/api/daily-international-job-postings/pricing and subscribe to
  **Basic (free)**, with the same account as the key; read the terms shown there.

## What the provider says

| Point | Value |
|---|---|
| Free plan | 1,000 postings = 100 requests a month, 1 request a second |
| Over the plan | not blocked, **billed** (USD 6 per 1,000 postings on Basic). Our counter is the only brake |
| Page | 10 postings, fixed |
| History | the last 3 months only; older postings are removed |
| Dates | `dateCreated` is **one day or one month**; a range is `dateCreatedMin` + `dateCreatedMax` together |
| Filters | `countryCode`, `title`, `occupation`, `industry`, `isDuplicate`, `isRecruiter`, `isActive`, and more; comma = or |
| Size first | `/api/v2/jobs/count` takes the same filters |
| Use | storing, analytics and AI enrichment allowed, reselling raw postings not (provider's FAQ; the binding text is RapidAPI's terms, not read by Claude) |

## A bug in the connector (step 9)

`lib/sources/techmap/client.ts` sends `dateCreated` and treats it as "from this day on". It means that day only.
It also sends no pause between requests, while the free plan allows one a second. Both are fixed before any load.

## Steps

1. **Fix the connector:** `dateCreatedMin`/`Max`, a pause of 1.1 s, `count` before fetching; tests with the fake API.
2. **One probe page** (1 request), after the subscription: check the field names against the reader and what is filled
   (text, canton, level, workload, language). Adjust the reader.
3. **Count before choosing:** a few `count` requests (all of Switzerland, IT titles, per month) show what 100 requests
   can cover.
4. **Choose the slice** (user decides, with the counts). Proposed: Switzerland, IT title words, the oldest of the three
   months first, because it disappears soonest; keep about 10 requests in reserve.
5. **Load:** `fetch` → `ingest --preview` → `ingest`, with a copy of the database first. The gate marks what x28
   already has.
6. **AI reading** of the new texts (about USD 0.0016 a text, so about USD 1.6 for 1,000), after showing the estimate.
7. **Compare the sources** on the data page: overlap, completeness. Then monthly: one fetch of the newest month.
