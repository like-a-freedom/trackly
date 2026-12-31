#!/usr/bin/env bash
set -euo pipefail
origin=${1:?Pass the public frontend origin}
command -v jq >/dev/null || { echo "Install jq to check API responses" >&2; exit 1; }
body=$(mktemp)
trap 'rm -f "$body"' EXIT
check() {
  local result
  if ! result=$(curl -sS --max-time 20 -o "$body" -w '%{http_code} %{content_type}' "${origin%/}$1"); then
    echo "$1 request failed" >&2
    return 1
  fi
  if [[ ! "$result" =~ ^200[[:space:]]application/json($|\;) ]] || ! jq -e "$2" "$body" >/dev/null 2>&1; then
    echo "$1 returned $result or invalid JSON. Verify Caddy preserves /api and serves the matching backend." >&2
    return 1
  fi
  echo "$1 OK"
}
failed=0
check '/api/tracks?bbox=0,0,0.001,0.001&zoom=16&mode=overview' '.type == "FeatureCollection" and (.features | type == "array")' || failed=1
check /api/feature-flags '(.auth | type == "boolean") and (.editor | type == "boolean")
  and ((env.EXPECT_EDITOR // "") == "" or (.editor|tostring) == env.EXPECT_EDITOR)
  and ((env.EXPECT_GOOGLE // "") == "" or (.google|tostring) == env.EXPECT_GOOGLE)
  and (env.EXPECT_OIDC_ISSUER == null or (.oidc.issuer // "") == env.EXPECT_OIDC_ISSUER)
  and ((env.EXPECT_AUTH // "") == "" or (.auth|tostring) == env.EXPECT_AUTH)' || failed=1
for path in /tracks/new /tracks/00000000-0000-4000-8000-000000000001/edit; do
  result=$(curl -sS --max-time 20 -o /dev/null -w '%{http_code} %{content_type}' "${origin%/}$path")
  if [[ "$result" != "200 text/html"* ]]; then
    echo "$path returned $result. Remove the legacy /tracks* proxy." >&2
    failed=1
  fi
done
exit "$failed"
