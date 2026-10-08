#!/bin/sh
# Dump the database and archive uploaded files. Keeps 7 days on the server and, when S3 settings
# are present, 14 days in off-server object storage.
# Run by cron nightly; run by hand with: docker compose ... exec backup backup.sh
set -eu
# The bucket must already exist; keys limited to one bucket may not create or list buckets.
[ -f /etc/backup.env ] && . /etc/backup.env

stamp=$(date -u +%Y%m%dT%H%M%SZ)
db="/backups/baltic-nexus-${stamp}.dump"
pg_dump --format=custom --no-owner --file="$db"
echo "backup: wrote $db ($(du -h "$db" | cut -f1))"
files="/backups/baltic-nexus-files-${stamp}.tar.gz"
if [ -d /uploads ]; then
  tar -czf "$files" -C /uploads .
  echo "backup: wrote $files ($(du -h "$files" | cut -f1))"
fi
find /backups -name 'baltic-nexus-*' -mtime +7 -delete

if [ -n "${S3_ENDPOINT:-}" ] && [ -n "${S3_ACCESS_KEY:-}" ]; then
  export RCLONE_CONFIG_OBJ_TYPE=s3 RCLONE_CONFIG_OBJ_PROVIDER=Other RCLONE_CONFIG_OBJ_ENDPOINT="$S3_ENDPOINT" \
         RCLONE_CONFIG_OBJ_REGION="${S3_REGION:-auto}" RCLONE_CONFIG_OBJ_ACCESS_KEY_ID="$S3_ACCESS_KEY" \
         RCLONE_CONFIG_OBJ_SECRET_ACCESS_KEY="$S3_SECRET_KEY" RCLONE_CONFIG_OBJ_FORCE_PATH_STYLE=true \
         RCLONE_CONFIG_OBJ_NO_CHECK_BUCKET=true
  target="obj:${BACKUP_BUCKET:-${S3_BUCKET}}/backups"
  for f in "$db" "$files"; do [ -f "$f" ] && rclone copyto "$f" "$target/$(basename "$f")"; done
  rclone delete --min-age 14d "$target"
  echo "backup: uploaded to $target"
else
  echo "backup: no S3 settings, kept the copies on this server only"
fi
