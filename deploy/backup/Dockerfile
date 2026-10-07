# Nightly PostgreSQL dump and uploaded-files archive at 02:30 UTC, optionally copied to S3-compatible storage with rclone.
FROM postgres:17-alpine
RUN apk add --no-cache rclone tzdata
COPY backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh \
 && echo "30 2 * * * /usr/local/bin/backup.sh >> /proc/1/fd/1 2>&1" > /etc/crontabs/root
# Cron jobs do not inherit the container environment, so save it for the script first.
CMD ["sh", "-c", "env | grep -E '^(PG|S3_|BACKUP_|TZ=)' | sed 's/^/export /' > /etc/backup.env && exec crond -f -l 8"]
