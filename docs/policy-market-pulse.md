# People & Policy and Market Pulse

The original project separates labour demand, staff reporting and aggregate migration and regulatory context. See `docs/insights-plan.md` I11–I12, the brief in the project conversation and `docs/metrics.md`. The redeveloped screens keep population measures separate from observed job postings. Public policy headlines are source links. Editorial drafts and vendor data use the staff database.

## Source coverage

The directory lists federal sources, each of the 26 cantonal portals, and selected municipal or mandated organisations. The [SEM directory](https://www.sem.admin.ch/de/kantonale-migrations-und-arbeitsmarktbehoerden) and [SEM integration contacts](https://www.sem.admin.ch/sem/fr/home/sem/kontakt/kantonale_behoerden/kantonale_ansprechstellen.html) point to the competent offices. Each canton has a direct migration authority reference. Cantonal monitoring uses a configured archive where available and bounded discovery on the canton portal elsewhere. A cantonal source can report an unavailable check. Each source displays its mode and last outcome. Supported sources can be enabled in `lib/policy/sources.json` after checking the publisher's permission, robots rules and date metadata. The first snapshot is a partial, bounded backfill. An archive or source link can cover articles beyond the local index.

The collector stores titles, dates and canonical links only, and excludes items without explicit publication dates. Relevance and priority are based on multilingual terms and remain approximate. Editors continue to review manually authored regulatory or statistical records before publication.

## Daily collection

`python3 scripts/collect-policy.py [source-id …]` updates the bounded index. The **Policy Watch** workflow runs daily at 05:17 Zürich time after merge to the default branch. It publishes a metadata-only GitHub Release asset, which the app refreshes hourly. It does not commit to the default branch. Where no reliable archive adapter exists, the source is labelled “Directory link”. If a publisher blocks access or changes its HTML, its outcome remains visible and prior indexed items are kept for up to a year.

## Market Pulse

The short window ends at the most recent posting snapshot. Its 1-, 7-, 10- or 30-day figures compare to an equally long earlier window. The coaching sheet below is monthly and separately labelled. Edition URLs are shareable, and the copy action includes the headline links.

Run `npm run pulse -- --preview` for a no-send local preview. By default the scheduled sender uses synthetic postings, even if the public site has received official policy headlines. Recipients must be approved by the team.

To activate email, set these **GitHub Actions secrets** on the repository: `RESEND_API_KEY`, `PULSE_FROM` (a sender on a verified domain), `PULSE_RECIPIENTS` (comma-separated), `PULSE_TEST_RECIPIENT` (one address) and `PULSE_DELIVERY_DATABASE_URL` (private PostgreSQL with table creation permission). Store addresses in secrets. In **Actions variables**, set `PULSE_FREQUENCY` to `daily`, `weekly`, `ten-day`, or `monthly` (default weekly, Monday). The 10-day cadence uses a fixed calendar anchor. Set `PULSE_PAUSED=1` to pause scheduled email, or remove an address from the recipient secret to unsubscribe. Set `PULSE_MANUAL_TEST=1` to allow a workflow dispatch to the approved test address only. Optional `PULSE_FILTERS` uses the same query parameters as Overview.

Use `PULSE_DATASET=staff` only after permission to share aggregates by email. It also requires `PULSE_APPROVE_STAFF_DATA=1`, a private `PULSE_MARKET_DATABASE_URL` secret and an access-controlled `PULSE_BASE_URL` variable. The sender stores a durable receipt per edition and address, keeps the original payload for idempotent retries, and clears it on provider acceptance. Reconcile unresolved receipts older than 23 hours with the provider before any resend. “Accepted” means the provider accepted the request and does not imply inbox delivery.
