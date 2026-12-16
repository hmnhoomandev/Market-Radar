# People & Policy and Market Pulse

The original project separates labour demand, staff reporting and aggregate migration and regulatory context. See `docs/insights-plan.md` I11–I12, the brief in the project conversation and `docs/metrics.md`. The redeveloped screens keep population measures separate from observed job postings. Public policy headlines are source links. Editorial drafts and vendor data use the staff database.

## Source coverage

The directory lists federal sources, each of the 26 cantonal portals, and selected municipal or mandated organisations. The [SEM directory](https://www.sem.admin.ch/de/kantonale-migrations-und-arbeitsmarktbehoerden) and [SEM integration contacts](https://www.sem.admin.ch/sem/fr/home/sem/kontakt/kantonale_behoerden/kantonale_ansprechstellen.html) point to the competent offices. Each canton has a direct migration authority reference. Cantonal monitoring uses a configured archive where available and bounded discovery on the canton portal elsewhere. A cantonal source can report an unavailable check. Each source displays its mode and last outcome. Supported sources can be enabled in `lib/policy/sources.json` after checking the publisher's permission, robots rules and date metadata. The first snapshot is a partial, bounded backfill. An archive or source link can cover articles beyond the local index.

The collector stores titles, dates and canonical links only, and excludes items without explicit publication dates. Relevance and priority are based on multilingual terms and remain approximate. Editors continue to review manually authored regulatory or statistical records before publication.

## Daily collection

`python3 scripts/collect-policy.py [source-id …]` updates the bounded index. The **Policy Watch** workflow runs daily at 05:17 Zürich time after merge to the default branch. It publishes a metadata-only GitHub Release asset, which the app refreshes hourly. It does not commit to the default branch. Where no reliable archive adapter exists, the source is labelled “Directory link”. If a publisher blocks access or changes its HTML, its outcome remains visible and prior indexed items are kept for up to a year.

## Market Pulse

Daily covers yesterday. Weekly covers the seven completed Zürich dates and sends Monday for the previous Monday–Sunday. Monthly covers the previous calendar month and sends on the first day. The data badge and market panel show snapshot coverage. The separate coaching sheet retains its month selector. The report emailed for a selected frequency has the window's own headline and market counts.

Open **Settings → Manage schedules, test email and policy rules** as an editor. Select any combination of Daily, Weekly and Monthly, add approved addresses, and enable scheduled sends. Clearing the enable checkbox pauses all editions. Remove a recipient to unsubscribe them. Schedules use the same private PostgreSQL database as the app and the GitHub Action. Users who have no editor session cannot call the settings actions.

## Free email testing

1. Start [Mailpit](https://mailpit.axllent.org/docs/install/) on the Mac, listening only on this machine: `mailpit --listen 127.0.0.1:8025 --smtp 127.0.0.1:1025`.
2. Set `PULSE_MAILPIT=1` in the app’s ignored `.env.local` and restart the app.
3. In the editor settings, choose an edition, type the test recipient and select **Send test email**. The message reaches the [Mailpit inbox](http://127.0.0.1:8025/). Mailpit does not deliver to external inboxes.

To receive a test in a real inbox without connecting the Powercoders domain, use a free [Resend account](https://resend.com/pricing). Create a [sending API key](https://resend.com/api-keys) and put it in `RESEND_API_KEY` in `.env.local`. Set `PULSE_MAILPIT=0`, `PULSE_TEST_RECIPIENT` to the email address on your Resend account, and `PULSE_FROM=onboarding@resend.dev`. Restart and send to that same approved address. A verified sender domain is required for other recipients. Run `npm run pulse -- --preview` for a no-send command-line preview.

## Scheduled delivery and policy selection

After merge, **Policy Watch** refreshes at 05:17 Zürich time and runs the due editions. Set GitHub Actions secrets `PULSE_MARKET_DATABASE_URL` to the same private database used by the editor app, `RESEND_API_KEY`, `PULSE_FROM` to a verified sender, and `PULSE_DELIVERY_DATABASE_URL` to a private PostgreSQL database for delivery receipts. By default, scheduled emails use the public Headcount Labs copy when available and generated demo data otherwise. To send licensed aggregate staff data, explicitly approve it with `PULSE_DATASET=staff`, `PULSE_APPROVE_STAFF_DATA=1`, and set an access-controlled `PULSE_BASE_URL`. The public demo remains separated. `PULSE_PAUSED=1` overrides the saved schedule. Without a shared settings DB, existing Actions variables `PULSE_FREQUENCY` and `PULSE_RECIPIENTS` can supply approved defaults. For the manually dispatched test, use `PULSE_MANUAL_TEST=1` and the single `PULSE_TEST_RECIPIENT` secret. The sender persists each edition/recipient receipt and reuses the same provider idempotency key on retries. Provider acceptance and inbox delivery are distinct outcomes.

Under **Policy watch selection rules**, editors can edit the inclusion, exclusion and priority phrases. An editor sees the saved selection immediately. The daily job applies it to the public index using the private settings database; the rules and recipients remain private. Extraction follows the configured publishers and their availability. Matching is deterministic and multilingual. No AI key or paid search API is required.

The Market Pulse email includes the sections selected under **Email content**. Use **Market Pulse → Email preview** to check the HTML and choose sections for a one-off test, or **Email recipients & schedule** to save sections for recurring editions. The preview send uses the displayed guest view's filters and reporting window. Staff figures are only available for separately approved scheduled delivery.
