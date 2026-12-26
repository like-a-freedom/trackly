#!/bin/sh
# The official entrypoint also sources this file at the end of first-time init.
set -eu
cluster_id() {
  LC_ALL=C pg_controldata "$PGDATA" | awk '/Database system identifier/ {print $NF}'
}
refuse() {
  echo "Refusing database startup: $1. See docs/specs/releases.md" >&2
  exit 1
}
marker="$PGDATA/.trackly-system-id"
if [ "$0" != /trackly/pg-start.sh ]; then
  # Only an explicitly initialized new cluster gets an automatic identity.
  cluster_id > "$marker"
  return 0
fi
expected=${TRACKLY_DB_SYSTEM_ID:-}
if [ -s "$PGDATA/PG_VERSION" ]; then
  if [ -z "$expected" ] && [ -s "$marker" ]; then expected=$(cat "$marker"); fi
  actual=$(cluster_id)
  [ -n "$expected" ] && [ "$actual" = "$expected" ] ||
    refuse 'unconfirmed or different PostgreSQL system identifier'
else
  [ -z "$expected" ] && [ "${TRACKLY_INIT_DB:-false}" = true ] ||
    refuse 'PGDATA is empty or misplaced, initialization requires explicit opt-in'
  if [ -e /var/lib/postgresql/PG_VERSION ] || [ -e /var/lib/postgresql/data/PG_VERSION ]; then
    refuse 'another cluster exists at a legacy mount'
  fi
fi
exec docker-entrypoint.sh postgres
