# Baltic Nexus

A platform for the Baltic startup ecosystem with three connected parts:

- **Events Hub** collects startup, tech, investor and research events in Vilnius, Riga and Tallinn from approved sources, removes duplicates, and helps each user find relevant events.
- **Visit Management** helps Go Vilnius and partner organizations run visits by foreign investors and business consultants: guest intake, programme building, partner coordination, documents, feedback and a visit report.
- **Deal flow** lets investors discover anonymous Baltic startups and request introductions. Startups decide what to share.

## Stack

| Part | Technology |
| --- | --- |
| Web app | Next.js 16, React 19, TypeScript (`apps/web`) |
| API and background worker | NestJS 12, TypeScript (`apps/api`) |
| Database | PostgreSQL 17 with Prisma 7 |
| Background jobs | BullMQ on Redis (Valkey) |
| Email | SMTP; Mailpit catches everything in development |
| Files | S3-compatible storage (MinIO in development) |

In development the browser talks only to the web app, which proxies `/api/*` to the API. In production the web app runs on Vercel and the browser calls the API at `api.<domain>` directly (set `NEXT_PUBLIC_API_URL`); the session cookie is shared through `COOKIE_DOMAIN`. This keeps uploads and per-address rate limits working, which a Vercel proxy would break.

## Run it with Docker (recommended)

Requirements: Node.js 22 or newer, pnpm 10, and Docker Desktop with WSL integration turned on.

```bash
cp .env.example .env          # defaults work as-is for local development
pnpm install
pnpm infra:up                 # PostgreSQL, Redis, Mailpit, MinIO
pnpm run bootstrap            # build the API, apply migrations, load demo data
pnpm dev                      # API on :4000, web app on :3000
```

Open http://localhost:3000. Outgoing emails appear in Mailpit at http://localhost:8025 and in the app under Admin, Email outbox.

## Run it without Docker

For a quick start on a machine without Docker:

1. In `.env`, set `STORAGE_DRIVER=local` and leave `SMTP_HOST=` empty.
2. Start PostgreSQL and Valkey from npm-managed binaries in a separate terminal: `pnpm local:infra`. It needs a Valkey server binary, set via `VALKEY_BIN`.
3. Run `pnpm run bootstrap`, then `pnpm dev`.

Emails are then written to the API log and shown in Admin, Email outbox.

## Demo mode

With `DEMO_MODE=true`, the sign-in page lists demo personas, so you can switch roles quickly:

| Persona | What to show |
| --- | --- |
| Rasa (Baltic Nexus admin) | Source register and "Fetch now", held imports, duplicate merge and undo, prospects, email outbox |
| Lina (Go Vilnius coordinator) | Visits, programme builder, partner and guest links, report |
| Tomas (founder) | Startup profile, anonymous card preview, request inbox, visit invitations |
| Morgan Lee (investor) | Discover, request an introduction, firm requests, disclosed details |
| Event seeker | Interests, "For you", saved events |

`pnpm seed` prints personal partner and guest links for the demo visits. Coordinators can also issue fresh links in the programme builder. In demo mode, the link appears on screen as well as in the email.

All demo records are fictional and labelled so. Real events come only from the Startup Lithuania feed when an admin runs a fetch. Startup Lithuania publishes no terms of use, so the source is marked "permission assumed for demo"; get written permission before launch.

Never enable `DEMO_MODE` in production. The API refuses to start if `NODE_ENV=production` and `DEMO_MODE=true`.

## Real sign-in

Sign-in buttons switch on automatically when their credentials are present in `.env`. Addresses listed in `ADMIN_EMAILS` become admins when they sign in.

In production, register the redirect URIs on the API domain instead: `https://api.<domain>/api/auth/google/callback` and `https://api.<domain>/api/auth/microsoft/callback`.

**Google:** in Google Cloud Console, open APIs & Services, then Credentials, and create an OAuth client ID of type "Web application". Add the redirect URI `http://localhost:3000/api/auth/google/callback`. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

**Microsoft:** in Microsoft Entra admin center, open App registrations, then New registration. Choose "Accounts in any organizational directory and personal Microsoft accounts" and add the web redirect URI `http://localhost:3000/api/auth/microsoft/callback`. Under Certificates & secrets, create a client secret. Copy the values into `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`, and keep `MICROSOFT_TENANT=common`.

Accounts are keyed by provider and subject. A Google and a Microsoft account with the same email are never merged automatically.

## Tests

```bash
pnpm test
```

This builds the API and runs unit tests and API tests against the `baltic_nexus_test` database. Set `TEST_DATABASE_URL` to use another database; its name must end in `_test`. Tests apply migrations without wiping data, and every run uses its own unique records.

The API tests cover:

- Anonymous discovery never exposing identifying fields.
- One open request per firm and startup, and three new requests per firm per day.
- Disclosure scoped to the accepted firm, latest values, deck download and revocation.
- Opt-in blocked when the anonymous summary names the company.
- Partner links limited to their own slots, guest links read-only, and no internal notes, phone or email in link views.
- Startup names hidden until the startup accepts.
- Event ingestion: unapproved sources skipped, out-of-scope events held with a reason, duplicates merged with both source links.

- Rate limits per client address, the event-form spam trap, data export and account deletion, coordinator management and withdrawing a source.

Unit tests parse saved snapshots of the real Startup Lithuania feed and the Vilnius Founders Luma calendar (`apps/api/test/fixtures`).

## Project structure

```
apps/api/
  prisma/schema.prisma        data model for all three parts
  prisma/migrations/          includes hand-written SQL for partial unique indexes and checks
  src/auth/                   Google and Microsoft sign-in, sessions, demo personas
  src/events/                 sources, adapters, import rules, duplicate scoring, digest
  src/visits/                 visits, agenda, partner and guest links, invitations, reports, jobs
  src/dealflow/               startups, discovery, requests, disclosures, decks, firms, prospects
  src/mail/ src/queue/ src/storage/   email outbox, BullMQ, private file storage
  src/account/                data export and account deletion
  src/common/                 audit log, rate limits
  src/seed/                   demo data (seed.ts) and the production source register (seed-prod.ts)
apps/web/src/app/             pages: events, visits, deals, admin, links (l/), invitations
docker-compose.yml            local infrastructure
deploy/                       production: API image, Compose stack, Caddy, backups, VM setup, Vercel guide
outreach/                     invitation texts for startups, partners and Go Vilnius
```

## Production

The production setup is one small Linux VM (an Azure VM in France Central, paid from the Azure for Students credit) running the API, worker, PostgreSQL, Valkey, Caddy for HTTPS and a nightly backup job with Docker Compose, plus the web app on Vercel.

1. On the VM: `deploy/setup-vm.sh`, then fill in `deploy/.env.production` from `deploy/.env.production.example`.
2. Start the stack with `deploy/update.sh`. It refuses to run while placeholders remain, then pulls, rebuilds and waits for the health check.
3. Load the source register once: `docker compose -f deploy/docker-compose.prod.yml exec api node dist/seed/seed-prod.js`. It creates no demo data and refuses to run if demo users exist.
4. Deploy the web app as described in `deploy/vercel.md`.

`OPERATIONS.md` covers updates, logs, backups and restore, secrets, feeds, takedown requests and data-rights requests.

Settings that matter in production, beyond the local ones: `PUBLIC_API_ORIGIN`, `COOKIE_DOMAIN`, `TRUST_PROXY`, `ADMIN_EMAILS` (who becomes admin and receives failure alerts), `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `WORKER_ENABLED` and `RATE_LIMIT_ENABLED`. The API refuses to start in production with `DEMO_MODE=true` or a weak `SESSION_SECRET`.

## Key rules built into the API

- **Events:** only Approved sources are fetched, and approval is re-checked when each fetch runs. Imported events missing a date or a hub city, or held for other reasons, wait for an admin. Duplicates on the same date merge automatically at a score of 0.90 or more; 0.70 to 0.89 goes to the admin queue. Every merge can be undone.
- **Visits:** links are hashed, personal and expiring, and a coordinator can revoke them. Internal notes, Internal documents and the guest's phone never leave coordinator views. Visit records are anonymized 24 months after closing.
- **Deal flow:** investors see only the anonymous card until a startup accepts and chooses what to share with that firm. Deck downloads re-check membership, acceptance and an active grant every time, and use two-minute links.
- **Email:** every email goes through an outbox table with an idempotency key, so retries never send twice. A sweep re-queues anything that failed.
