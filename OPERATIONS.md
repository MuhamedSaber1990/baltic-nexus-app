# Operations

How to run Baltic Nexus in production. The web app runs on Vercel; the API, worker, PostgreSQL, Valkey and backups run with Docker Compose on one Azure VM (France Central) in `/opt/baltic-nexus`. Uploaded files are kept on the server in the `uploads` volume.

All server commands below run on the VM from `/opt/baltic-nexus`. This shorthand saves typing:

```bash
alias dc='docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production'
```

## First deployment

1. Create the VM and storage bucket, register the domain, and set DNS as described in `deploy/vercel.md`.
2. On the VM: `bash deploy/setup-vm.sh <git-repo-url>`. It stops after creating `deploy/.env.production`.
3. Fill in every `<...>` value in `deploy/.env.production`.
4. Run `bash deploy/update.sh`. It builds, starts everything and waits for the API health check.
5. Load the source register and the Go Vilnius host, once: `dc exec api node dist/seed/seed-prod.js`.
6. Sign in on the web app with an address listed in `ADMIN_EMAILS`; you become admin.
7. Add coordinators under Admin → Host coordinators.

## Deploy an update

```bash
bash deploy/update.sh
```

Pulls `main`, rebuilds the API image, applies new database migrations on start, and waits until the API is healthy. Vercel deploys the web app by itself on every push to `main`.

## Check health and logs

```bash
dc ps                       # all services should be "running" and the API "healthy"
dc logs -f --tail 100 api   # one line per request, plus job and email messages
dc logs --tail 50 caddy     # certificate and proxy problems
curl -s https://api.<your-domain>/api/health
```

Set up a free UptimeRobot monitor on `https://api.<your-domain>/api/health` every 5 minutes. It alerts you when the API is down.

Admins also get an email when an event source fails to fetch or an email fails after its last retry.

## Backups

The `backup` service dumps the database every night at 02:30 UTC. It keeps 7 days on the VM and 14 days in the storage bucket under `backups/`.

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

Off-server copies go to the Backblaze B2 bucket set in `S3_BUCKET` (EU Central), kept for 14 days. To use one, download the file from the bucket, copy it to the VM, then `docker cp <file> $(dc ps -q backup):/backups/` and restore as above.

Test a restore once a month on a scratch database so you know it works.

## Rotate a secret

1. Change the value in `deploy/.env.production` (and at the provider, for API keys).
2. `dc up -d api` to restart with the new value.

Changing `SESSION_SECRET` signs everyone out and invalidates file download links that are in flight. That is harmless.

## Event sources

- **Fetch now:** Admin → Sources → Fetch now. Sources are also fetched on their own schedule.
- **A source fails:** the admin alert email includes the error. Check the source URL in a browser. Feeds change format occasionally; the importer then needs a code fix.
- **Takedown request from an organizer:** Admin → Sources → Withdraw. Fetching stops, events only that source listed are unpublished, and its links are removed from merged events. Reply to the organizer confirming removal. To remove a single event instead, unpublish it from Admin → Event review.

## People and access

- **Add a coordinator:** Admin → Host coordinators. Unknown emails become invitations that apply at first sign-in.
- **Suspicious account:** Admin → Prospects and accounts → Hold for review. A held account cannot send introduction requests.
- **Revoke a partner or guest link:** open the visit → Issued links → Revoke.
- **Someone asks for their data:** signed-in users can download it from their account page. For anyone else, export with `dc exec postgres psql -U bn baltic_nexus` and reply within one month.
- **Someone asks to be deleted:** signed-in users can delete their account themselves. Startup owners must transfer or remove their profiles first.

## Capacity

The Always Free VM has 2 CPUs and 12 GB of memory. At pilot scale the stack uses well under 2 GB. If builds become slow, build the image elsewhere and push it to a registry instead of building on the VM.
