#!/usr/bin/env bash
set -eu
name="trackly-caddy-test-$$"
port=55880
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$name" -p "127.0.0.1:$port:80" -v "$(cd "$(dirname "$0")/.." && pwd)/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.11.6-alpine >/dev/null
for i in $(seq 1 30); do
  if curl -s -o /dev/null "http://127.0.0.1:$port/"; then break; fi
  sleep 1
done
headers=$(curl -sI "http://127.0.0.1:$port/")
case "$headers" in *'geolocation=(self)'*) ;; *) echo 'same-origin geolocation is blocked' >&2; exit 1;; esac
status=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/sitemap.xml")
# No backend is configured in this fixture: a proxy attempt returns 502.
[ "$status" = 502 ] || { echo "sitemap did not reach backend: $status" >&2; exit 1; }
robots=$(curl -s "http://127.0.0.1:$port/robots.txt")
case "$robots" in *"http://127.0.0.1:$port/sitemap.xml"*) ;; *) echo "robots sitemap does not use request origin: $robots" >&2; exit 1;; esac
forwarded=$(curl -s -H 'X-Forwarded-Proto: https' -H 'Host: tracks.example' "http://127.0.0.1:$port/robots.txt")
case "$forwarded" in *'https://tracks.example/sitemap.xml'*) ;; *) echo 'robots ignores public HTTPS origin behind proxy' >&2; exit 1;; esac
for path in /auth/callback /auth/google/callback /auth/oidc/callback; do
  headers=$(curl -sI "http://127.0.0.1:$port$path?state=fixture&code=fixture")
  for policy in 'referrer-policy: no-referrer' 'cache-control: no-store'; do
    echo "$headers" | grep -iqF "$policy" || { echo "missing $policy for $path" >&2; exit 1; }
  done
done
