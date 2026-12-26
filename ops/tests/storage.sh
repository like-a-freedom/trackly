#!/usr/bin/env bash
# Resolve the real production mounts without touching the operator's Compose project.
set -euo pipefail
export POSTGRES_USER=fixture POSTGRES_PASSWORD=fixture POSTGRES_DB=fixture
for file in docker-compose.dev.yaml docker-compose.aarch64.prod.yaml docker-compose.amd64.prod.yaml; do
  mount=/var/lib/postgresql/data
  if [[ $file == *amd64* ]]; then mount=/var/lib/postgresql; fi
  docker compose --env-file /dev/null -f "$file" config --format json |
    jq -e --arg mount "$mount" '.services.db | any(.volumes[]; .target == $mount and .type == "bind")
      and (.entrypoint | index("/trackly/pg-start.sh") != null)' >/dev/null ||
    { echo "$file: missing direct PGDATA mount or startup guard" >&2; exit 1; }
done

image=${POSTGIS_IMAGE:-postgis/postgis:18-3.6-alpine}
name=trackly-volume-test-$$
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true; docker volume rm "$name" >/dev/null' EXIT
docker volume create "$name" >/dev/null
mount=$(docker image inspect "$image" --format '{{range $path, $_ := .Config.Volumes}}{{$path}}{{end}}')
start() {
  docker run --name "$name" -d --entrypoint sh -v "$name:$mount" -v "$PWD/ops/pg-start.sh:/trackly/pg-start.sh:ro" -v "$PWD/ops/pg-start.sh:/docker-entrypoint-initdb.d/99-trackly.sh:ro" \
    -e POSTGRES_PASSWORD -e TRACKLY_INIT_DB="$1" -e TRACKLY_DB_SYSTEM_ID="$2" "$image" /trackly/pg-start.sh >/dev/null
}
reject() {
  start "$@"
  for _ in {1..20}; do
    if [[ $(docker inspect "$name" --format '{{.State.Status}}') == exited ]]; then
      docker logs "$name" 2>&1 | grep -q 'Refusing'
      docker rm -v "$name" >/dev/null
      return
    fi
    sleep 0.3
  done
  echo 'Unexpectedly accepted a missing or different cluster' >&2
  exit 1
}
ready() {
  for _ in {1..60}; do
    if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then return; fi
    sleep 1
  done
  docker logs "$name"; exit 1
}
reject false ''
start true ''
ready
id=$(docker exec "$name" psql -U postgres -Atc 'select system_identifier from pg_control_system()')
docker stop "$name" >/dev/null
docker rm -v "$name" >/dev/null
reject false '999'
start false ''
ready
test "$(docker exec "$name" psql -U postgres -Atc 'select system_identifier from pg_control_system()')" = "$id"
