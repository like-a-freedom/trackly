#!/usr/bin/env bash
# Rehearse on an isolated copy of the production services, never the host's .env or volumes.
set -euo pipefail
tmp=$(mktemp -d)
export COMPOSE_DISABLE_ENV_FILE=1
unset TRACKLY_DB_IMAGE TRACKLY_PREVIOUS_CADDYFILE TRACKLY_CADDYFILE RUN_BROWSER
export EXPECT_EDITOR=true EXPECT_AUTH=false TRACKLY_CADDY_PORT=80
export COMPOSE_PROJECT_NAME="trackly-upgrade-$$" COMPOSE_FILE="$tmp/compose.json"
export POSTGRES_DB=fixture POSTGRES_USER=fixture POSTGRES_PASSWORD=fixture
export TRACKLY_INIT_DB=false TRACKLY_DB_SYSTEM_ID="" FEATURE_EDITOR=true
export OIDC_ISSUER="" OIDC_CLIENT_ID="" OIDC_CLIENT_SECRET="" OIDC_REDIRECT_URI="" OIDC_DISPLAY_NAME=""
export GOOGLE_CLIENT_ID="" GOOGLE_CLIENT_SECRET="" JWT_SECRET="" GOOGLE_REDIRECT_URI=""
prod=${PROD_FILE:-docker-compose.amd64.prod.yaml}
mount=/var/lib/postgresql
if [[ $prod == *aarch64* ]]; then mount=/var/lib/postgresql/data; fi
docker compose --env-file /dev/null -f "$prod" config --format json |
  jq --arg mount "$mount" --arg path "$tmp" --arg api "$1" --arg ui "$2" '
    del(.name, .services[].container_name, .services[].build, .networks[].name, .volumes)
    | .volumes.pg = {}
    | (.services.db.volumes[] | select(.target == $mount)) = {type:"volume",source:"pg",target:$mount}
    | .services.frontend.volumes[0].source = ($path+"/Caddyfile")
    | .services.db.environment.TRACKLY_INIT_DB = "false"
    | .services.db.ports = ["127.0.0.1::5432"]
    | .services.backend.image = $api | .services.frontend.image = $ui
    | .services.frontend.ports = ["127.0.0.1::80"]
    | .services.backend.healthcheck.interval = "2s"
    | .services.db.healthcheck.interval = "2s"' > "$COMPOSE_FILE"
jq -e --arg mount "$mount" '.services.db.volumes |
  any(.[]; .target == $mount and .source == "pg" and .type == "volume")
  and all(.[]; .type != "bind" or .read_only == true)' "$COMPOSE_FILE" > /dev/null
dc() { docker compose --env-file /dev/null "$@"; }
cleanup() { dc down -v >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
cp frontend/Caddyfile "$tmp/Caddyfile"
echo '{"services":{"db":{"environment":{"TRACKLY_INIT_DB":"true"}}}}' > "$tmp/init.json"
dc -f "$COMPOSE_FILE" -f "$tmp/init.json" up -d --wait --wait-timeout 90 db
db=$(dc ps -q db)
sql() { docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -At -U fixture -d fixture "$@"; }
export DATABASE_URL="postgres://fixture:fixture@$(dc port db 5432)/fixture"
# An incompatible historical migration must fail before SQLx applies even one pending version.
sql -c 'CREATE DATABASE incompatible'
git archive fc255b95c65aa14830e6733ddc768d26f51b986c backend/migrations | tar -xf - -C "$tmp"
sqlx migrate run --source "$tmp/backend/migrations" --database-url "${DATABASE_URL%/*}/incompatible"
if dc run --no-deps --rm -T -e DATABASE_URL=postgres://fixture:fixture@db:5432/incompatible backend --migrate > "$tmp/refusal" 2>&1; then exit 1; fi
grep -q '20260201000000 checksum differs' "$tmp/refusal"
test "$(sql -d incompatible -c 'SELECT count(*) FROM _sqlx_migrations')" = 13
# Keep the incompatible history separate from the selected production revision.
legacy=${SOURCE_REVISION:-5edffbd2510a731f3276c68b6f24f641e73e8a4b}
baseline=$legacy
if [[ $legacy == 5edffbd2510a731f3276c68b6f24f641e73e8a4b ]]; then
  # The production SHA was rebased. This reachable commit has the identical tree.
  baseline=d270248409278d53612adb4195a6f173eb10652c
  test "$(git rev-parse "$baseline^{tree}")" = 246fcea0588d452c056f2d4254337e26baa21ff7
fi
mkdir "$tmp/source"
git archive "$baseline" backend/migrations | tar -xf - -C "$tmp/source"
sqlx migrate run --source "$tmp/source/backend/migrations"
sql <<'SQL'
INSERT INTO tracks (name,categories,geom,length_km,hash,is_public,session_id)
SELECT name, '{bike}', ST_GeomFromText('MULTILINESTRING((1 1,2 2),(3 3,4 4))',4326),10,name,visible,
 '00000000-0000-4000-8000-000000000001' FROM (VALUES ('old ride',true),('own ride',false)) AS f(name,visible);
INSERT INTO pois (name,geom) VALUES ('old poi',ST_GeogFromText('POINT(1 1)'));
INSERT INTO track_pois (track_id,poi_id) SELECT tracks.id,pois.id FROM tracks,pois;
SQL
sql -c 'SELECT * FROM _sqlx_migrations ORDER BY version' > "$tmp/history"
test "$(wc -l < "$tmp/history")" -eq "$(find "$tmp/source/backend/migrations" -name '*.sql' | wc -l)"
snapshot="SELECT id, name, ST_AsEWKB(geom), session_id, is_public, hr_data IS NULL FROM tracks ORDER BY id;
 SELECT id,name,ST_AsEWKB(geom::geometry) FROM pois ORDER BY id;
 SELECT track_id,poi_id FROM track_pois ORDER BY 1,2;"
sql -c "$snapshot" > "$tmp/before"
# Stopped app containers supply the source image records. Only the DB uses historical code.
git show "$baseline:frontend/Caddyfile" > "$tmp/legacy"
jq --arg rev "$legacy" --arg proxy "$tmp/legacy" '
  .services.frontend.volumes[0].source=$proxy |
  (.services.frontend,.services.backend).labels["org.opencontainers.image.revision"]=$rev' "$COMPOSE_FILE" > "$tmp/source.json"
dc -f "$tmp/source.json" create --no-build --no-recreate backend frontend
id=$(sql -c 'SELECT system_identifier FROM pg_control_system()')
jq --arg id "$id" '.services.db.environment.TRACKLY_DB_SYSTEM_ID=$id' "$COMPOSE_FILE" > "$tmp/target"
mv "$tmp/target" "$COMPOSE_FILE"
revision=$(git rev-parse HEAD)
digest() { docker image inspect --format '{{.Id}}' "$1"; }
export BACKEND=$(digest "$1") FRONTEND=$(digest "$2")
jq -n --arg rev "$legacy" '{release:{tag_name:"v1.0.0",body:("Upgrade from: "+$rev+"\n## Breaking changes\nProxy\n## Migration\nUpgrade proxy\n## Rollback\nRestore\n## Verification\nRun tests")}}' |
  GITHUB_SHA=$revision REGISTRY=local python3 .github/scripts/validate-release.py --manifest |
  jq '.backend |= split("@")[1] | .frontend |= split("@")[1]' > "$tmp/release.json"
jq -e --argjson installed "$(sql -c 'SELECT max(version) FROM _sqlx_migrations')" \
  '.migration_required == (.schema > $installed) and .caddy_update_required == true' "$tmp/release.json"
upgrade() { python3 ops/upgrade.py "$1" "$tmp/release.json" "$tmp/rollback" auto --maintenance; }
jq '.schema += 1' "$tmp/release.json" > "$tmp/mismatch.json"
if python3 ops/upgrade.py apply "$tmp/mismatch.json" "$tmp/rollback" auto --maintenance > "$tmp/refusal" 2>&1; then exit 1; fi
grep -q 'Release schema' "$tmp/refusal" || { cat "$tmp/refusal"; exit 1; }
test ! -e "$tmp/rollback"
sql -c 'SELECT * FROM _sqlx_migrations ORDER BY version' | cmp "$tmp/history" -
sql -c "$snapshot" | cmp "$tmp/before" -
if python3 ops/upgrade.py apply "$tmp/release.json" "$tmp/rollback" auto > "$tmp/refusal" 2>&1; then exit 1; fi
grep -q maintenance "$tmp/refusal" || { cat "$tmp/refusal"; exit 1; }
jq '.services.db.environment.TRACKLY_DB_SYSTEM_ID="999"' "$COMPOSE_FILE" > "$tmp/wrong.json"
if COMPOSE_FILE="$tmp/wrong.json" upgrade apply > "$tmp/refusal" 2>&1; then exit 1; fi
grep -q TRACKLY_DB_SYSTEM_ID "$tmp/refusal" || { cat "$tmp/refusal"; exit 1; }
git show "$baseline:frontend/Caddyfile" > "$tmp/Caddyfile"
if upgrade apply > "$tmp/refusal" 2>&1; then exit 1; fi
grep -q Caddy "$tmp/refusal" || { cat "$tmp/refusal"; exit 1; }
test ! -e "$tmp/rollback"
# Rehearse a host-mounted Caddyfile with a custom listener, as in production.
sed 's/^:80 {/:8015 {/' frontend/Caddyfile > "$tmp/Caddyfile"
export TRACKLY_CADDY_PORT=8015
if upgrade check > "$tmp/mismatch" 2>&1; then exit 1; fi
grep -q TRACKLY_CADDY_PORT "$tmp/mismatch" || { cat "$tmp/mismatch"; exit 1; }
jq '.services.frontend.ports=["127.0.0.1::8015"]' "$COMPOSE_FILE" > "$tmp/target"
mv "$tmp/target" "$COMPOSE_FILE"
upgrade check
sql -c 'SELECT * FROM _sqlx_migrations ORDER BY version' | cmp "$tmp/history" -
test ! -e "$tmp/rollback"
if TRACKLY_PREVIOUS_CADDYFILE="$tmp/missing" upgrade check > "$tmp/refusal" 2>&1; then exit 1; fi
grep -q TRACKLY_PREVIOUS_CADDYFILE "$tmp/refusal" || { cat "$tmp/refusal"; exit 1; }
upgrade apply
test -s "$tmp/rollback/data.dump"
test -s "$tmp/rollback/verified"
jq -e '.backend.id and .frontend.id and .db.id' "$tmp/rollback/images.json"
cmp "$tmp/legacy" "$tmp/rollback/Caddyfile"
test "$(sql -c 'SELECT count(*) FROM _sqlx_migrations')" = "$(find backend/migrations -name '*.sql' | wc -l | tr -d ' ')"
sql -c "$snapshot" | cmp "$tmp/before" -
origin="http://$(dc port frontend 8015)"
curl -fs --retry 10 --retry-connrefused --retry-delay 1 "$origin/health"
EXPECT_EDITOR=true EXPECT_AUTH=false bash .github/scripts/check-frontend-api.sh "$origin"
tracks="$origin/api/tracks?bbox=0,0,5,5&zoom=13&mode=overview"
curl -fsS "$tracks" | jq -e '[.features[].properties.name] == ["old ride"]'
curl -fsS -H 'X-Session-Id: 00000000-0000-4000-8000-000000000001' "$tracks" |
  jq -e '([.features[].properties.name]|sort) == ["old ride","own ride"]'
(cd frontend && TRACKLY_UPGRADE_URL="$origin" bun run test:e2e --config playwright.upgrade.config.ts --output "$tmp/results")

# Failed external acceptance must stop both writers without touching the database.
jq '.upgrade_from=.revision' "$tmp/release.json" > "$tmp/retry.json"
cp "$tmp/Caddyfile" "$tmp/previous"
if TRACKLY_PREVIOUS_CADDYFILE="$tmp/previous" python3 ops/upgrade.py apply "$tmp/retry.json" "$tmp/second" http://127.0.0.1:1 --maintenance > "$tmp/failure" 2>&1; then exit 1; fi
test -s "$tmp/second/verified"
grep -q '127.0.0.1:1/health' "$tmp/failure" || { tail "$tmp/failure"; exit 1; }
test -z "$(dc ps -q frontend backend)"
test "$(sql -c 'SELECT system_identifier FROM pg_control_system()')" = "$id"
