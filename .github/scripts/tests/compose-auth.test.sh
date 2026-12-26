#!/usr/bin/env bash
set -eu
root="$(cd "$(dirname "$0")/../../.." && pwd)"
for file in "$root/docker-compose.amd64.prod.yaml" "$root/docker-compose.aarch64.prod.yaml"; do
  GOOGLE_CLIENT_ID=test-client GOOGLE_CLIENT_SECRET=test-secret \
  GOOGLE_REDIRECT_URI=https://tracks.example/auth/callback JWT_SECRET=test-secret-at-least-32-characters-long \
  FEATURE_EDITOR=false FRONTEND_BASE_URL=https://tracks.example \
  docker compose -f "$file" config --format json | python3 -c '
import json, sys
env = json.load(sys.stdin)["services"]["backend"]["environment"]
expected = {"FEATURE_EDITOR":"false","TRACKLY_MIGRATION_MODE":"verify","GOOGLE_CLIENT_ID":"test-client", "GOOGLE_CLIENT_SECRET":"test-secret", "GOOGLE_REDIRECT_URI":"https://tracks.example/auth/callback", "JWT_SECRET":"test-secret-at-least-32-characters-long", "FRONTEND_BASE_URL":"https://tracks.example"}
missing = [key for key, value in expected.items() if env.get(key) != value]
if missing:
    sys.exit("backend does not receive auth configuration: " + ", ".join(missing))
'
done
