# Baltic Nexus

A B2B networking, event and foreign-investment visit platform for Lithuania. Investors, businesses, startups, entrepreneurs and anyone curious meet through events, connections, organizations and an anonymous Idea Panel; A host institution and its partner institutions run investor visits in the same system. The whole site, its emails and the visitor agenda are in English and Lithuanian.

**Live site:** [balticnexus.dpdns.org](https://balticnexus.dpdns.org). The event list, event pages, organization pages and the help page are open without an account. The network, the Idea Panel, the visit manager and the admin pages need a signed-in account with the right role, so they are shown in a live demonstration rather than with public demo accounts. Organizations, ideas and visits marked "(sample)" are invented; imported events and their organizer pages are real.

- **Events:** startup, tech and investor events from all of Lithuania, plus online events, collected from approved sources and merged when the same event is listed twice, plus native events run on the platform with free registration, capacity and waitlist, private access codes and email invitations, QR check-in and guest lists.
- **Network:** profiles, Business Pages for companies, startups and investment firms, people search, connection requests, real-time messages with files, notifications, blocking and reporting.
- **Meetings and calendar:** one-to-one meetings between connected people, a private calendar subscription link, and a dashboard.
- **Matching:** suggested people to meet, scored by complementary goals, shared interests, role fit and industry. A free Groq model gives a second opinion and a short explanation; the algorithm always decides.
- **Idea Panel:** startups and entrepreneurs post pitches, patents and concepts as anonymous cards. Investors and businesses request contact; each author chooses, per person, what to reveal.
- **Feedback and reporting:** short feedback requests after events and meetings, organizer totals, and an admin-only Investor Visit Report.
- **Organizations:** companies, startups, investor firms, government agencies and startup hubs with a public profile (registry facts, revenue history, market research, documents, members, events by role) and a trust score from 0 to 100 with tiers (Diamond, Gold, Silver, Bronze), built from the Registry Centre's open data, rekvizitai.vz.lt (on admin request) and entries with proof. Startup hubs verify their startups; admins verify investors.
- **Help assistant:** a Help window on every page answers questions in English or Lithuanian from the help articles in `apps/api/knowledge`, with links to its sources. Signed-in people can also ask about their own events, meetings, notifications and role application; the assistant only reads, never changes anything. When it cannot help it opens a support form, and admins answer tickets by email. Admins see how often it solves questions without a person, ratings and answers to improve.
- **Visit manager:** visits with day-by-day agendas (meetings, flights, hotels, transport, meals, links to organizations, people and events), partner proposals approved by the Lead, institution confirmations, bookings, emails, tasks, documents, costs and a status timeline; agenda templates, an RFI archive, the Investor Data Hub, visitor NPS surveys, institution feedback and an issue register. Visitors get a private agenda link with a PDF and a calendar subscription. A visit's status only moves forward, or to Cancelled while the visit is open. Levels: Lead, Member, IT admin, Partner, Regional. The host institution is set with `HOST_ORG_SLUG`.

Sign-in uses a one-time email code; people then set a password. Every role except General User is approved by an admin.

## Stack

| Part | Technology |
| --- | --- |
| Web app | Next.js 16, React 19, TypeScript (`apps/web`) |
| API and background worker | NestJS 12, TypeScript (`apps/api`) |
| Database | PostgreSQL 17 with Prisma 7 |
| Background jobs | BullMQ on Valkey (Redis-compatible) |
| Real-time | Server-sent events from the API |
| Email | SMTP (Gmail in production); Mailpit or the API log in development |
| Files | Local volume or S3-compatible storage |
| Second opinions and help assistant | Groq API (optional; without a key the assistant quotes help articles) |
| Help search | MiniSearch (BM25) plus multilingual-e5-small embeddings run locally with Transformers.js |

In development the browser talks only to the web app, which proxies `/api/*` to the API. In production the web app runs on Vercel and the browser calls the API at `api.<domain>` directly (`NEXT_PUBLIC_API_URL`); the session cookie is shared through `COOKIE_DOMAIN`.

## Run it with Docker

Requirements: Node.js 22 or newer, pnpm 10, and Docker Desktop with WSL integration turned on.

```bash
cp .env.example .env          # defaults work as-is for local development
pnpm install
pnpm infra:up                 # PostgreSQL, Valkey, Mailpit, MinIO
pnpm run bootstrap            # build the API, apply migrations, load demo data
pnpm dev                      # API on :4000, web app on :3000
```

Open http://localhost:3000. Outgoing emails appear in Mailpit at http://localhost:8025 and under Admin → Email outbox.

## Run it without Docker

1. In `.env`, set `STORAGE_DRIVER=local` and leave `SMTP_HOST=` empty.
2. Start PostgreSQL and Valkey from npm-managed binaries in a separate terminal: `pnpm local:infra` (set `VALKEY_BIN` to a Valkey server binary).
3. Run `pnpm run bootstrap`, then `pnpm dev`.

Emails are then written to the API log and shown under Admin → Email outbox.

## Demo mode

With `DEMO_MODE=true` the sign-in page lists demo personas, so you can switch roles without email codes:

| Persona | What to try |
| --- | --- |
| Rasa (admin) | Role approvals, reported users, event review, duplicates with AI verdicts, sources, feedback, Investor visits, email outbox |
| Lina (business) | Organizes the demo events: manage page with attendees, access codes, invitations, check-in and attendee feedback |
| Tomas (startup) | My ideas and contact requests, matches, meetings with Morgan, the feedback page |
| Morgan Lee (investor) | Idea Panel and contact requests, people search, meetings, calendar link |
| Event seeker (general) | Events, registering, guest lists of shared events, connecting with co-attendees |
| Demo entrepreneur | A patent and a concept idea, answering contact requests |

All demo records are fictional and labelled so. Never enable `DEMO_MODE` in production; the API refuses to start with `NODE_ENV=production` and `DEMO_MODE=true`.

## Sign-in and roles

1. A person enters their email and gets a 6-digit code (stored only as a keyed hash; 5 attempts, valid 10 minutes, limited per address and per IP).
2. The first sign-in creates a General account. The onboarding wizard asks for a name, interests, goals and a password (at least 10 characters), and lets them apply for a role.
3. Later sign-ins use email and password. Ten wrong passwords lock password sign-in for 15 minutes.
4. Admins approve or reject role applications under Admin → Role approvals. Addresses in `ADMIN_EMAILS` become admins when they sign in.

What each role may do is defined in one place, `apps/api/src/common/permissions.ts`, and the web app reads the same capabilities from `/api/auth/me`.

## Tests

```bash
pnpm test
```

This builds the API and runs 204 tests in 25 files (75 unit tests, 129 end-to-end tests of the API) against the `baltic_nexus_test` database (`TEST_DATABASE_URL` overrides it; the name must end in `_test`). Tests apply migrations without wiping data, and every run uses its own unique records. They cover, among others:

- Sign-in codes, lockout, step-up, onboarding, approvals and the capabilities of each role.
- Business Pages and people search limits; guest lists hidden from non-attendees and opt-outs.
- Registration capacity under parallel requests, waitlist promotion, single-use codes, invitations and check-in.
- Connection rules per role, no chat before acceptance, real-time delivery, meetings only between connections, calendar output and feed rotation.
- Duplicate review: merging, keeping a pair separate, undoing a merge (event, source links and attendees come back), admin-only access, and a second opinion that never merges by itself.
- The visit status order: forward only, cancel while open, and a completed visit stays closed.
- Paging of the public event list and refusal of invalid values.
- Match scoring, and Groq timeouts, rate limits, bad answers and the daily budget falling back to the algorithm, with no personal data in prompts.
- Idea Panel anonymity, the identifying-words check, private and unlisted visibility, request limits, per-requester disclosure and document access.
- Feedback timing and privacy, the Investor Visit Report and its CSV, retention, the email budget, and data export and account deletion across all tables.

### Load smoke test

`scripts/load-smoke.mjs` runs parallel clients against the busiest read endpoints and reports throughput, latency percentiles and errors. Against a local API started with `RATE_LIMIT_ENABLED=false`:

```bash
node scripts/load-smoke.mjs --base http://localhost:4000 --concurrency 25 --seconds 30
```

Against production, stay under the limit of 300 requests per minute per IP:

```bash
node scripts/load-smoke.mjs --base https://api.<domain> --concurrency 4 --seconds 60 --rate 4
```

## Project structure

```
apps/api/
  prisma/schema.prisma        data model
  prisma/migrations/          includes hand-written SQL for partial unique indexes and checks
  src/auth/                   email codes, passwords, sessions, /auth/me, demo personas
  src/profiles/               profiles, onboarding, role applications, admin approvals and accounts
  src/directory/              Business Pages and people search
  src/events/                 sources, adapters, import rules, duplicate scoring, native events, check-in, guest lists
  src/network/                connections, messages, real-time stream, notifications, blocks and reports
  src/calendar/               meetings, calendar feed, dashboard
  src/matching/ src/ai/       match score, Groq second opinions
  src/ideas/                  Idea Panel, lockable idea sections
  src/govilnius/              visit manager, visitor link and PDF, templates, RFIs, Data Hub, staff levels
  src/trust/                  organization facts per source, registry and Rekvizitai clients, trust scoring
  src/feedback/ src/reports/  feedback after events and meetings, Investor Visit Report
  src/ops/                    retention job
  src/mail/ src/queue/ src/storage/   email outbox and budget, BullMQ, private file storage
  src/account/                data export and account deletion
  src/common/                 permissions, audit log, rate limits, taxonomy
  src/seed/                   demo data (seed.ts), the production source register (seed-prod.ts) and visit manager sample data (seed-govilnius.ts)
apps/web/src/app/             pages
scripts/                      local infrastructure, load smoke test
deploy/                       API image, Compose stack, Caddy, backups, VM setup, Vercel guide
```

## Production

One small Azure VM (France Central) runs the API and worker, PostgreSQL, Valkey, Caddy for HTTPS and a nightly backup job with Docker Compose; the web app runs on Vercel. `OPERATIONS.md` covers setup, updates, logs, backups and restore, secrets, email limits, retention and requests from people about their data.

Settings that matter in production beyond the local ones: `PUBLIC_API_ORIGIN`, `COOKIE_DOMAIN`, `TRUST_PROXY`, `ADMIN_EMAILS`, `SMTP_*`, `MAIL_DAILY_BUDGET`, `GROQ_API_KEY`, `WORKER_ENABLED` and `RATE_LIMIT_ENABLED`. The API refuses to start in production with `DEMO_MODE=true` or a weak `SESSION_SECRET`.

## Rules built into the API

- **Events:** only approved sources are fetched, and approval is re-checked on each fetch. Records without a date or a place, in the past or outside Lithuania are held with a reason, never dropped. Duplicates on the same date merge automatically at a score of 0.90 or more; pairs from 0.70 to 0.89 go to the admin queue, where a Groq second opinion is shown next to the pair. The model never merges by itself. A native event is never merged away, and every merge can be undone.
- **Public event list:** `GET /api/events` takes `limit` (1 to 200, default 200) and `offset`, refuses invalid values with 400, and sends the total in `X-Total-Count`. The website serves `robots.txt` (public pages only) and a `sitemap.xml` of the public pages and published events.
- **Visits:** a status change is checked on the server (`apps/api/src/govilnius/visits.status.ts`), and the form offers only allowed changes.
- **Privacy by default:** guest lists show only to attendees and respect opt-outs; ideas show only their anonymous card until the author accepts; organizers see feedback totals only after three answers; nothing personal is sent to Groq.
- **Downloads:** idea documents and message files are checked again on every download and served through two-minute links.
- **Email:** every email goes through an outbox table with an idempotency key, so retries never send twice, within a daily budget that keeps sign-in codes flowing first.
- **Retention:** a daily job removes what is past its period (`apps/api/src/ops/retention.ts`, listed in the privacy notice).

## Recent changes

- **29 November 2026:** the duplicate second opinion only records its verdict and never merges; visit status changes are checked on the server; the public event list pages with `limit` and `offset`; `robots.txt` and `sitemap.xml` on the website; new tests for undoing a merge and keeping a pair separate (204 tests in all); invented names for all sample visits.
- **20 November 2026:** mail is never sent to sample accounts.
- **15 to 19 November 2026:** more duplicates found across websites, labelled fields read on event pages, the visitor agenda as a calendar subscription, a public help page, and upgrades of Next.js and the API dependencies.
