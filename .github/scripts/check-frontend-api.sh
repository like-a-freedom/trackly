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
check /api/feature-flags '(.auth | type == "boolean") and (.editor | type == "boolean")' || failed=1
exit "$failed"
