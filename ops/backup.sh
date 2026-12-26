#!/usr/bin/env bash
# Caller has stopped all writers. Never restore over the running database.
set -euo pipefail
umask 077
db=${1:?database container}
dir=${2:?new backup directory}
mkdir "$dir"
image=$(docker inspect "$db" --format '{{.Image}}')
data=$(dirname "$0")/data.sql
summary() {
  docker exec -i "$1" sh -ec 'psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$data"
}
summary "$db" > "$dir/before"
docker exec "$db" sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$dir/data.dump"

copy=$(docker run --network none -d -e POSTGRES_USER=postgres -e POSTGRES_DB=postgres \
  -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" "$image")
trap 'docker rm -fv "$copy" >/dev/null' EXIT
for attempt in {1..90}; do
  if docker exec "$copy" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  if [[ $attempt = 90 ]]; then echo "Restore database unavailable" >&2; exit 1; fi
  sleep 1
done
docker exec "$copy" createdb -T template0 -U postgres verify
docker exec -i "$copy" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d verify < "$dir/data.dump"
docker exec -i "$copy" psql -XAt -v ON_ERROR_STOP=1 -U postgres -d verify < "$data" | cmp "$dir/before" -
echo "Restored and checked data in isolation" > "$dir/verified"
