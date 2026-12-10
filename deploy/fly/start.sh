#!/bin/sh
# Starts Redis for the job queue, applies pending migrations, then runs the API and worker.
set -e
# Nothing is saved to disk: schedules are created again at start, and emails are queued again from the outbox.
# BullMQ needs the noeviction policy.
redis-server --bind 127.0.0.1 --port 6379 --save "" --appendonly no --maxmemory 48mb --maxmemory-policy noeviction &
./node_modules/.bin/prisma migrate deploy
exec node --enable-source-maps dist/main.js
