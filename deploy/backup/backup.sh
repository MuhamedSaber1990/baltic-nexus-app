#!/bin/sh
# Dump the database, keep 7 days locally and 14 days in object storage.
# Run by cron nightly; run by hand with: docker compose ... exec backup backup.sh
set -eu
[ -f /etc/backup.env ] && . /etc/backup.env

stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="/backups/baltic-nexus-${stamp}.dump"
pg_dump --format=custom --no-owner --file="$file"
echo "backup: wrote $file ($(du -h "$file" | cut -f1))"
find /backups -name 'baltic-nexus-*.dump' -mtime +7 -delete

if [ -n "${S3_ENDPOINT:-}" ] && [ -n "${S3_ACCESS_KEY:-}" ]; then
  export RCLONE_CONFIG_OBJ_TYPE=s3 RCLONE_CONFIG_OBJ_PROVIDER=Other RCLONE_CONFIG_OBJ_ENDPOINT="$S3_ENDPOINT" \
         RCLONE_CONFIG_OBJ_REGION="${S3_REGION:-eu-frankfurt-1}" RCLONE_CONFIG_OBJ_ACCESS_KEY_ID="$S3_ACCESS_KEY" \
         RCLONE_CONFIG_OBJ_SECRET_ACCESS_KEY="$S3_SECRET_KEY" RCLONE_CONFIG_OBJ_FORCE_PATH_STYLE=true
  target="obj:${BACKUP_BUCKET:-${S3_BUCKET}}/backups"
  rclone copyto "$file" "$target/$(basename "$file")"
  rclone delete --min-age 14d "$target"
  echo "backup: uploaded to $target"
else
  echo "backup: S3 settings missing, kept local copy only"
fi
