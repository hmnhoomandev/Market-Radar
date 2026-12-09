# Market Radar MVP: demo script

About 15 minutes. It walks the pipeline in the order the data moves: structure → load → clean → AI check → metrics → dashboard. Everything runs locally on the x28 test sample (357 postings, as of 2026-12-01).

## Before the demo

- Stop any running `next dev`: the local database (PGlite) serves one process at a time.
- `.env.local` has `LOCAL_DATABASE=1`, an `EDITOR_PASSWORD` and a `SESSION_SECRET`. `OPENROUTER_API_KEY` is needed only to ask the AI again; the demo uses stored answers.
- The sample is in `vendor-data/x28/x28_test_sample_merged.json`. It is ignored by Git and is never shown outside the team.
- Run `npm run dev`, open http://localhost:3000/studio and sign in, so that `/quality`, `/review` and `/explorer` open.

## 1. Structure (2 min)

- `docs/mvp-plan.md` §3: x28 file → raw layer → cleaning rules → tag mapping → AI enrichment → resolved values → ten metrics → `/explorer`.
- `docs/data-model.md` §4: every field keeps its x28 value, its AI value and the resolved value, with the rule that decided.
- `/quality` → **Reference data**: ESCO (about 3k occupations and 13.5k skills in four languages) plus our own catalogues: 17 role families, 69 skills, 284 tools.

## 2. Load (2 min)

```sh
LOCAL_DATABASE=1 npm run pipeline -- ingest x28 vendor-data/x28/x28_test_sample_merged.json
```

- The report: 357 loaded, 9 duplicates merged, personal data removed from texts (e-mails, phone numbers).
- Run the same command again: 0 new jobs. Loading is idempotent.

## 3. Clean and map (2 min)

- `/quality` → **x28 test sample**: the universe and what is excluded, with reasons (duplicates, non-IT jobs such as mechanics and PLC programmers), and the flags `stale`, `multi_region`, `no_location`.
- `/quality` → **x28 tag mapping**: x28 tags mapped to ESCO and to our catalogues: by exact name, alias, AI candidate or manual review. Coverage per tag type.
- `LOCAL_DATABASE=1 npm run pipeline -- coverage` prints the same in the terminal.

## 4. AI check (3 min)

- `/quality` → **AI enrichment**: the applied model, its cost, and how each field resolves: AI and x28 agree, the AI refines x28, one source only, or a conflict.
- The model comparison: the same texts answered by three models, with agreement per field.
- `/review`: open one posting. The AI's quotes are highlighted in the text, so each value can be checked against its evidence.
- `LOCAL_DATABASE=1 npm run evaluate`: accuracy per field for the AI and for x28 on the 20 checked postings, with precision and recall for the lists.
- Say clearly: the spot check was done by Claude on the user's behalf; the figures are a first reading, not an independent check.

## 5. Metrics (1 min)

- `docs/metrics.md`: ten metrics with exact definitions, one shared filter and the own-dimension rule (a panel ignores its own filter and highlights the selection instead).
- `tests/metrics.test.ts`: every metric is checked on a synthetic fixture with answers worked out by hand.

## 6. Dashboard (5 min)

Open `/explorer`:

1. The key figures: IT postings, the entry-level share, "German not required", the share through agencies.
2. Click **ZH** on the canton map. Every panel recalculates; the map keeps all cantons and highlights ZH. A chip appears in the filter bar.
3. Click **Software Developer** in role families: the panel opens its ESCO occupations. "All role families" goes back.
4. Click **Programming languages** in hard skills: the panel drills down to the languages. "All categories" goes back.
5. Switch **Entry-level only** in the filter bar, or click the entry-level figure.
6. Languages: click **German + English**. Employers: switch between direct employers and agencies.
7. New postings per month: click a month to filter; click it again to clear. Point at the note: the sample is a snapshot, so older months hold only postings still online.
8. Rising and falling says "not enough postings" with 3-month periods: it needs at least 30 jobs per period. Switch to **6 months**: the periods are large enough, and only significant changes are listed.
9. Copy the URL: the whole filter is in it, so a view can be shared as a link. **Clear all** resets it.

## Open questions to close the demo

From `docs/mvp-plan.md` §12: can x28 provide history, seniority for all postings and the licence terms for AI processing and display?
