# Free hosting: the API on Fly.io

The long-term setup after the Azure server:

| Part | Where |
|---|---|
| Website | Vercel (see `deploy/vercel.md`) |
| Database | Neon, PostgreSQL 17, region Frankfurt |
| Files | Backblaze B2 bucket, through `STORAGE_DRIVER=s3` |
| API, job worker and Redis | one 512 MB machine on the Fly.io Free plan, region `fra` |
| Nightly database backup | GitHub Actions (`.github/workflows/backup.yml`), to the same bucket, kept 14 days |

No data is kept on the machine. The queue's Redis runs inside it and saves nothing: schedules are created again at start, and emails are queued again from the outbox.

The Free plan covers 5 USD of use a month once a card is on file, and this machine uses 3.69 USD. Keep it to one machine, with no volume and no dedicated IPv4 address, and nothing is charged.

## First deploy

Run from the repository root.

```bash
fly auth login
fly apps create baltic-nexus-api          # if the name is taken, change `app` in deploy/fly/fly.toml too
```

Set the secrets. Values are typed or piped, never committed:

```bash
# The database address from Neon: the direct one, not the pooled one, because migrations run at start.
fly secrets set --stage -a baltic-nexus-api DATABASE_URL='postgresql://...'

# Everything else is the same as on the old server, so copy it across without printing it.
# The files bucket is the one the old server already used for its backups (files and backups have different prefixes).
ssh <old server> "grep -E '^(SESSION_SECRET|ADMIN_EMAILS|SMTP_HOST|SMTP_PORT|SMTP_SECURE|SMTP_USER|SMTP_PASS|MAIL_FROM|S3_ENDPOINT|S3_REGION|S3_BUCKET|S3_ACCESS_KEY|S3_SECRET_KEY|GROQ_API_KEY|GROQ_MODEL|GROQ_DAILY_BUDGET|CHAT_MODEL)=' /opt/baltic-nexus/deploy/.env.production" \
  | fly secrets import --stage -a baltic-nexus-api
```

Deploy and check:

```bash
fly deploy --config deploy/fly/fly.toml --dockerfile deploy/fly/Dockerfile --ha=false
curl https://baltic-nexus-api.fly.dev/api/health
fly logs -a baltic-nexus-api
```

`--ha=false` keeps it to one machine. Without it Fly starts two, which goes over the free allowance.

## The real address

```bash
fly certs add api.balticnexus.dpdns.org -a baltic-nexus-api
```

To get the certificate before any traffic moves, add the `_acme-challenge` CNAME record that `fly certs setup api.balticnexus.dpdns.org` prints, and wait until `fly certs check` says it is issued. Then point `api` at the app with the A and AAAA records from the same command (in Cloudflare: "DNS only", grey cloud). The web app needs no change, because the API address stays the same.

To go back to the old server, set the A record of `api` to the old server's address again and delete the AAAA record. The old server needs `WORKER_ENABLED=true` to run jobs and send email.

## Later deploys

```bash
fly deploy --config deploy/fly/fly.toml --dockerfile deploy/fly/Dockerfile --ha=false
```

Migrations run when the machine starts. Take a database dump first if a migration removes data.

## Backups

`.github/workflows/backup.yml` dumps the database every night at 02:30 UTC and uploads it to `backups/` in the bucket. It needs these repository secrets: `BACKUP_DATABASE_URL` (the Neon address), `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY`. Run it by hand from the Actions tab to test it.

To restore: download a dump and run `pg_restore --no-owner --clean --if-exists -d '<database address>' <file>`.

GitHub switches off scheduled workflows in a repository with no activity for 60 days, and sends an email first. Press "Enable workflow" in the Actions tab when that happens.

## What to watch

- **One machine:** `fly machine list -a baltic-nexus-api` must show one machine, with no volume and no dedicated IPv4 address.

- **Fly usage page:** under 5 USD a month. Outbound traffic counts toward the same total.
- **Neon compute hours:** the free plan has 100 a month. The host's check uses `/api/health/live`, which does not ask the database, and the two frequent jobs run hourly here (`EVENTS_TICK_MINUTES`, `MAIL_SWEEP_MINUTES`), so the database can sleep between visits.
- **Memory:** `fly machine status` and the Metrics page. The help assistant searches by words here (`CHAT_EMBEDDINGS=off`), because the embedding model alone needs about 600 MB.
