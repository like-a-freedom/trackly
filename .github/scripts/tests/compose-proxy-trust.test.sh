#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
for file in docker-compose.dev.yaml docker-compose.amd64.prod.yaml docker-compose.aarch64.prod.yaml; do
  for configured in '' true; do
    TRUST_PROXY_HEADERS="$configured" POSTGRES_USER=trackly POSTGRES_PASSWORD=test \
      docker compose --env-file /dev/null -f "$file" config --format json 2>/dev/null |
      python3 -c 'import json,sys; actual=json.load(sys.stdin)["services"]["backend"]["environment"].get("TRUST_PROXY_HEADERS"); expected=sys.argv[1] or "false"; assert actual == expected, (sys.argv[2],actual,expected)' "$configured" "$file"
  done
done

# The development metrics endpoint also exposes Caddy's administration API.
POSTGRES_USER=trackly POSTGRES_PASSWORD=test \
  docker compose --env-file /dev/null -f docker-compose.dev.yaml config --format json |
  python3 -c 'import json,sys
ports = json.load(sys.stdin)["services"]["frontend"]["ports"]
assert all(p.get("host_ip") == "127.0.0.1" for p in ports if p["target"] == 2019), "Caddy admin API exposed outside loopback"'
