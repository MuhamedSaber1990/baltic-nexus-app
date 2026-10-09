#!/usr/bin/env bash
# Deploy the latest code: pull, rebuild, restart. Run on the VM from the repository folder.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=deploy/.env.production
COMPOSE=(docker compose -f deploy/docker-compose.prod.yml --env-file "$ENV_FILE")

[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE (copy deploy/.env.production.example)"; exit 1; }
# Placeholders look like <your-domain>; legitimate values such as "Name <address>" contain an @ or a space.
PLACEHOLDER='<[a-z0-9-]+>'
if grep -Ev '^\s*#' "$ENV_FILE" | grep -Eq "$PLACEHOLDER"; then
  echo "These settings still contain placeholders:"; grep -En "$PLACEHOLDER" "$ENV_FILE" | grep -Ev '^[0-9]+:\s*#'; exit 1
fi

git pull --ff-only

# Migrations run when the new API container starts, so take a backup first. Skipped only on the very
# first deploy, when there is no database yet. A failed backup stops the deploy.
if [ -n "$("${COMPOSE[@]}" ps -q --status running backup 2>/dev/null)" ]; then
  echo "==> Backing up the database before deploying"
  "${COMPOSE[@]}" exec -T backup backup.sh
fi

"${COMPOSE[@]}" up -d --build --remove-orphans
docker image prune -f >/dev/null

echo "==> Waiting for the API to report healthy"
for _ in $(seq 1 60); do
  status=$(docker inspect --format '{{.State.Health.Status}}' "$("${COMPOSE[@]}" ps -q api)" 2>/dev/null || true)
  [ "$status" = healthy ] && { echo "API healthy."; "${COMPOSE[@]}" ps; exit 0; }
  sleep 3
done
echo "API did not become healthy. Recent logs:"; "${COMPOSE[@]}" logs --tail 80 api; exit 1
