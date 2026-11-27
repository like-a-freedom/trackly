#!/usr/bin/env bash
set -euo pipefail

# Exercise the real Caddy boundary: client-supplied identity headers must be replaced.
root=$(cd "$(dirname "$0")/../../.." && pwd)
fixture=$(mktemp -d)
name="trackly-proxy-test-$$"
cleanup() {
  docker rm -f "$name-frontend" "$name-backend" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
trap cleanup EXIT
cat > "$fixture/Caddyfile" <<'CADDY'
{
  auto_https off
  admin off
}
:8080 {
  respond "{http.request.header.X-Forwarded-For}|{http.request.header.X-Real-IP}"
}
CADDY
docker network create "$name" >/dev/null
docker run -d --name "$name-backend" --network "$name" --network-alias backend \
  -v "$fixture/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.11.6-alpine >/dev/null
docker run -d --name "$name-frontend" --network "$name" -p 127.0.0.1::80 \
  -v "$root/frontend/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.11.6-alpine >/dev/null
port=$(docker port "$name-frontend" 80/tcp | awk -F: '{print $NF}')
response=''
for attempt in $(seq 1 30); do
  if response=$(curl --fail --silent -H 'X-Forwarded-For: 203.0.113.99' \
    -H 'X-Real-IP: 198.51.100.99' "http://127.0.0.1:$port/api/proxy-test"); then
    break
  fi
  sleep 0.1
done
python3 - "$response" <<'PY'
import ipaddress
import sys

forwarded, real = sys.argv[1].split('|')
assert forwarded == real, (forwarded, real)
assert ipaddress.ip_address(forwarded) not in {
    ipaddress.ip_address('203.0.113.99'), ipaddress.ip_address('198.51.100.99')
}, 'Caddy forwarded a client-supplied identity'
PY
