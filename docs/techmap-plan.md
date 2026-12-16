# TechMap: getting real data (plan)

Status: proposed by Claude on 2026-12-14. Facts below come from the provider's own pages (jobdatafeeds.com,
api.techmap.io); RapidAPI's pages gave nothing readable.

## Where we are (2026-12-14)

The user subscribed to the free plan; 15 of the month's 100 requests are used. Measured for Switzerland, IT title
words, posted 2026-09-15 to 2026-12-13:

| Question | Count |
|---|---|
| All postings, every profession | 576,906 |
| IT title words, every level | 12,543 (4,419 in the last 30 days) |
| `careerLevel=Junior` | 516 (446 without the provider's duplicates) |
| `careerLevel=Junior,Intern,Student,Apprentice`, without duplicates | **837 = 84 requests** |
| Germany and Austria, IT title words | 86,151 |

So all beginner IT postings of Switzerland for three months fit into one month of the free plan.

- **Only beginners: yes.** The `careerLevel` filter is not in the provider's parameter list, but it works. The level
  is the provider's guess (in a sample of 10 "Junior" postings only 3 titles said so), so the AI reading still decides.
- **Several countries:** `countryCode=de,at` works.
- The text is in `jsonLD.description`; company, state, city, level and work type are flat fields. No duplicates were
  returned with `isDuplicate=false`.
- One probe page of each kind is kept in `vendor-data/techmap/` (outside Git). Nothing was loaded into the database.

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

## The connector

Fixed on 2026-12-14 to match real answers: date ranges (`dateCreatedMin`/`Max`; `dateCreated` alone means one day),
one request a second, the `result` list and `jsonLD`, a level filter and a `count` command.

```
npm run pipeline -- count techmap --since 2026-09-15 --until 2026-12-13
npm run pipeline -- fetch techmap --since 2026-09-15 --until 2026-12-13 --pages 84
npm run pipeline -- ingest techmap <file> --preview
npm run pipeline -- ingest techmap <file>
npm run pipeline -- enrich
```

## Next

1. User decides: Switzerland beginners only (proposed), or also other levels or countries.
2. `fetch` (84 requests), a copy of the database, `ingest --preview`, `ingest`.
3. AI reading of the new texts, about USD 1.3, after showing the estimate.
4. Then every week or month: fetch the new days only (`--since` the last load), so nothing falls out of the 3 months.
   Later the same steps run from the data page (docs/quality-page-plan.md), and if wanted on a schedule.
