#!/usr/bin/env bash
set -euo pipefail
name=trackly-smoke-$$
config=${3:-"$PWD/frontend/Caddyfile"}
cleanup() {
  docker rm -fv "$name-ui" "$name-api" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null || true
}
docker network create "$name" >/dev/null
trap cleanup EXIT
run() { docker run -d --network "$name" --name "$name-$1" "${@:2}" >/dev/null; }
run db --network-alias db -e POSTGRES_PASSWORD=fixture "${POSTGIS_IMAGE:-postgis/postgis:18-3.6-alpine}"
for attempt in {1..60}; do
  if docker exec "$name-db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  if [ "$attempt" = 60 ]; then echo "PostGIS did not start" >&2; exit 1; fi
  sleep 1
done
run api --network-alias backend -e DATABASE_URL=postgres://postgres:fixture@db:5432/postgres "$1"
port=${TRACKLY_CADDY_PORT:-80}
[[ $port =~ ^[0-9]+$ ]]
run ui -p "127.0.0.1::$port" -v "$config:/etc/caddy/Caddyfile:ro" "$2"
origin="http://$(docker port "$name-ui" "$port/tcp")"
curl --retry 20 --retry-delay 1 --retry-all-errors --max-time 3 -fs "$origin/health" >/dev/null ||
  { echo "Caddy did not serve HTTP /health on port $port" >&2; exit 1; }
curl -fsSI --max-time 10 "$origin/tracks/new" | grep -i '^content-security-policy:' | grep -q 'wasm-unsafe-eval'
bash .github/scripts/check-frontend-api.sh "$origin"
if [[ ${RUN_BROWSER:-false} == true ]]; then
  cd frontend
  TRACKLY_UPGRADE_URL="$origin" bun run test:e2e --config playwright.upgrade.config.ts
fi
