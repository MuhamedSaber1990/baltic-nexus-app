# Operations

How to run Baltic Nexus in production. The web app runs on Vercel; the API, worker, PostgreSQL, Valkey and backups run with Docker Compose on one Azure VM (France Central) in `/opt/baltic-nexus`. Uploaded files are kept on the server in the `uploads` volume.

All server commands below run on the VM from `/opt/baltic-nexus`. This shorthand saves typing:

```bash
alias dc='docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production'
```

## First deployment

1. Create the VM, register the domain and set DNS as described in `deploy/vercel.md`.
2. On the VM: `bash deploy/setup-vm.sh <git-repo-url>`. It stops after creating `deploy/.env.production`.
3. Fill in every `<...>` value in `deploy/.env.production` with `nano`. Never paste secrets into chats or tickets.
4. Run `bash deploy/update.sh`. It builds, starts everything and waits for the API health check.
5. Load the event source register once: `dc exec api node dist/seed/seed-prod.js`. It creates no demo data and refuses to run if demo users exist.
6. Sign in on the web app with an address listed in `ADMIN_EMAILS`; you become admin.

## Deploy an update

```bash
git pull --ff-only && bash deploy/update.sh
```

`update.sh` refuses to run while placeholders remain, takes a database and files backup first, rebuilds the API image, applies new database migrations when the API starts, and waits until it is healthy. Migrations that delete data check first and stop the start-up if there is data they would lose. Vercel deploys the web app by itself on every push.

## Check health and logs

```bash
dc ps                       # all services running, the API "healthy"
dc logs -f --tail 100 api   # requests, jobs, email and retention messages
dc logs --tail 50 caddy     # certificate and proxy problems
curl -s https://api.<your-domain>/api/health
```

Set up a free UptimeRobot monitor on `https://api.<your-domain>/api/health` every 5 minutes.

Admins get an email when an event source fails to fetch, when an email fails after its last retry, and once a day when the email budget is reached.

## Background jobs

They run inside the API container (`WORKER_ENABLED=true`):

| Job | When | What |
| --- | --- | --- |
| events.tick | every 15 min | fetch due event sources |
| events.digest | every 6 h | weekly "for you" digests |
| events.invite_cleanup | daily | remove expired event invitations |
| ideas.expire | hourly | expire contact requests after 14 days |
| feedback.request | hourly | ask for feedback after events and meetings |
| ops.retention | daily | delete or blank data past its retention period |
| mail.sweep | every 5 min | retry undelivered email |
| trust.daily | daily | recompute organization trust scores |

## Email

Email goes out through Gmail SMTP with an app password. Gmail allows about 500 emails a day, so the API keeps to `MAIL_DAILY_BUDGET` (default 450) per rolling 24 hours: sign-in codes and alerts may use all of it, everyday email stops at 90%, and digests, feedback requests and chat reminders at 60%. Held email retries hourly; bulk email that waited 48 hours is dropped.

Admin → Email outbox shows the last 100 emails, delivery errors and the budget. Email text is not shown in production.

If the budget is reached often, move to a sending provider with your own domain (Gmail cannot send from a free domain at scale) and raise `MAIL_DAILY_BUDGET`.

## Second opinions (Groq)

Set `GROQ_API_KEY` (free at console.groq.com) and `GROQ_MODEL` (default `openai/gpt-oss-20b`). `GROQ_DAILY_BUDGET` caps calls per day (default 800). Without a key, or when Groq fails, the algorithm decides alone. To check which models a key can use:

```bash
dc exec -T api node -e 'fetch("https://api.groq.com/openai/v1/models",{headers:{authorization:"Bearer "+process.env.GROQ_API_KEY}}).then(r=>r.json()).then(j=>console.log(j.data.map(m=>m.id).join("\n")))'
```

## Help assistant

The help assistant (the Help button on every page) answers from the articles in `apps/api/knowledge/<en|lt>/*.md` and, for signed-in people, reads their own events, meetings, notifications and role application. It never changes anything; when it cannot help it opens a support form, and the ticket is emailed to `ADMIN_EMAILS`.

- **Settings:** `CHAT_ENABLED`, `CHAT_MODEL` (default `openai/gpt-oss-120b`, chosen over gpt-oss-20b and Qwen with `apps/api/scripts/eval-answers.mjs`; same `GROQ_API_KEY`), `CHAT_DAILY_BUDGET` (model answers per day, default 1500), `CHAT_EMBEDDINGS` (`local` or `off`) and `CHAT_MODEL_CACHE` (`/app/models`, the `models` volume). Without a key, past the budget or while Groq is rate limited, the assistant quotes the best matching help sections instead.
- **Memory:** with `CHAT_EMBEDDINGS=local` the API loads a 120 MB multilingual model (about 600 MB of memory) on start. If the VM runs short, set `CHAT_EMBEDDINGS=off`; search then uses words only.
- **Editing help articles:** change or add Markdown files (front matter `title` and `url`, one `## ` heading per question), keep the English and Lithuanian files section by section in the same order, deploy, and the index rebuilds on start. Admin → Assistant → Rebuild help index does the same without a restart. `node apps/api/scripts/eval-retrieval.mjs` (after `pnpm --filter api build`) measures search quality on `apps/api/test/fixtures/assistant-eval.json`.
- **Tickets:** Admin → Support tickets. A reply is emailed to the person; resolved tickets are deleted after 12 months, assistant conversations after 90 days.
- **Quality:** Admin → Assistant shows conversations, the share solved without a person, ratings, answer times, lookups used and answers to improve.

## Backups

The `backup` service dumps the database and archives uploaded files every night at 02:30 UTC, and `update.sh` does the same before each deploy. It keeps 7 days on the VM and 14 days in the Backblaze B2 bucket.

```bash
dc exec backup backup.sh                 # back up now
dc exec backup ls -lh /backups           # local copies
```

Restore a backup (this replaces the current data, so stop the API first):

```bash
dc stop api
dc exec backup sh -c 'pg_restore --clean --if-exists --no-owner -d "$PGDATABASE" /backups/<file>.dump'
dc start api
```

Restore uploaded files from the matching archive:

```bash
dc stop api
dc run --rm --no-deps -v baltic-nexus_backups:/backups --entrypoint sh api -c 'rm -rf /app/storage/files && tar -xzf /backups/baltic-nexus-files-<stamp>.tar.gz -C /app/storage'
dc start api
```

To use an off-server copy, download it from the bucket, copy it to the VM, then `docker cp <file> $(dc ps -q backup):/backups/` and restore as above. Test a restore once a month on a scratch database.

## Rotate a secret

1. Change the value in `deploy/.env.production` with `nano` (and at the provider, for API keys and passwords).
2. `dc up -d --force-recreate api` to restart with the new value.

Changing `SESSION_SECRET` signs everyone out and invalidates sign-in codes and download links in flight, which is harmless. It also changes every private calendar link, every shared visitor agenda link and every check-in QR code: people must copy their calendar link again, and tickets show a new code. Avoid rotating it shortly before an event.

## Visit manager

- **Host:** the organization that runs visits (the visit team) is part of every visit, signs the visit emails and appears on the visitor's agenda and PDF. `HOST_ORG_SLUG` names it (default `visit-host`). Its name and city come from its organization record; the city is used in emails ("visit to Kaunas", "vizitas į Kauną"), and without one the emails say Lithuania. Changing the host's name or city shows in emails within a minute.
- **Access:** platform admins act as IT admins of the visit manager. Give the visit team and partner staff their level under Visits → Users and access (Lead, Member, IT admin for the visit team; Partner or Regional for partner institutions). Only a Lead or a platform admin can hand out the Lead level. The person must have signed in once.
- **Institutions:** government agencies are organizations; create them under Visits → Users and access. The host must be a government agency whose slug matches `HOST_ORG_SLUG`.
- **Sample data:** `dc exec api node dist/seed/seed-govilnius.js` loads the illustrative visits, templates, RFIs and Data Hub content (all marked "(sample)" / "(pavyzdys)"); `dc exec api node dist/seed/seed-govilnius.js --remove` deletes only those rows.
- **Visitor links:** sharing an agenda again replaces the visitor's link. Links are derived from `SESSION_SECRET`, so rotating it also invalidates every shared agenda link.

## Organizations and trust

- **Refresh facts:** Admin → Organizations and trust → Refresh. The Registry Centre source reads the open legal-entity register on data.gov.lt; the Rekvizitai source runs only when an admin asks, checks robots.txt, waits 10 seconds between requests and caches results for a day.
- **Verify:** admins verify organizations and grant the verified-investor badge on the same page. Startup hubs confirm their own startups.

## Event sources

- **Fetch now:** Admin → Sources → Fetch now. Feeds are fetched while you wait; a crawl runs as a background job and its result appears under Last fetch. Sources are also fetched on their own schedule. Events anywhere in Lithuania and online events are imported; events elsewhere are held for review.
- **Crawl sources (type "Website listing"):** the crawler reads the listing page, follows event links on the same site (by default addresses containing "event" or "rengin"; set a link pattern when the site uses other paths) and reads each page with the same reader as "import from a link": schema.org JSON-LD, then Open Graph tags, then dates and places in the text (English and Lithuanian). Listings that embed their events as JSON-LD need no page visits. It obeys robots.txt (Disallow and Crawl-delay), waits between pages (1.5 s by default), reads at most "Max pages" pages and stops after two minutes. Only event facts are stored. The Last fetch line shows pages read, pages skipped by robots, parse failures, past events and pages without a date; every run is also recorded in the audit log as `source.fetch`.
- **A site changes its layout:** the crawl finds fewer events or many "without date"; check an event page in a browser and adjust the link pattern. A page with no readable date is skipped, never held.
- **A source fails:** the alert email includes the error. Check the source URL in a browser; feeds change format occasionally and the importer then needs a code fix.
- **Takedown request from an organizer:** Admin → Sources → Withdraw. Fetching stops, events only that source listed are unpublished, and its links are removed from merged events. To remove a single event, unpublish it from Admin → Event review.

## People and access

- **Role applications:** Admin → Role approvals. Approving changes the account type at once and emails the person.
- **Reported or suspicious accounts:** Admin → Reported users. Holding an account for review stops it from sending requests; suspending it also signs it out everywhere.
- **Someone asks for their data:** signed-in users download it from their account page. For anyone else, export with `dc exec postgres psql -U bn baltic_nexus` and reply within one month.
- **Someone asks to be deleted:** signed-in users delete their account themselves; it is anonymized at once. Otherwise an admin can suspend the account and handle the request by hand.
- **Investor Visit Report:** Admin → Investor visits. Every view and CSV download is recorded in the audit log (`report.investors.*`).

## Retention

`ops.retention` runs daily and logs what it removed. The periods live in `apps/api/src/ops/retention.ts` and are listed in the privacy notice; change both together.

## Capacity

The VM has 2 vCPUs and 4 GB of memory with 2 GB of swap. A load smoke test of 240 requests over a minute from outside answered every request, with a 95th percentile of 125 ms; locally the API served about 1,450 requests a second on the busiest read endpoints (see `scripts/load-smoke.mjs`). The rate limit is 300 requests per minute per IP. If builds on the VM become slow, build the image elsewhere and push it to a registry.

## Free hosting

Everything above describes the Azure server. The same API also runs at no cost on Fly.io with the database on Neon; the steps are in [deploy/fly/README.md](deploy/fly/README.md). What differs there:

- `/api/health/live` is the host's check. It does not ask the database, so the database can sleep when nobody uses the site.
- `EVENTS_TICK_MINUTES` and `MAIL_SWEEP_MINUTES` are 60 (15 and 5 on Azure). Sign-in emails are still sent at once; an email that failed is tried again within the hour.
- `CHAT_EMBEDDINGS=off`: the help assistant searches its articles by words, because the embedding model does not fit in 512 MB.
- Uploaded files go to object storage (`STORAGE_DRIVER=s3`), and the nightly backup runs in GitHub Actions.
