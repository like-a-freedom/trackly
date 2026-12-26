#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export STATE=$tmp BACKEND=sha256:be FRONTEND=sha256:fe REGISTRY=ghcr.io/test GITHUB_REF_NAME=v1.0.0
docker() {
  local key=${@: -1}
  case "$3" in
    inspect)
      if [ -e "$STATE/${key##*/}" ]; then cat "$STATE/${key##*/}"
      else echo "${ERROR:-ERROR: $key: not found}" >&2; return 1; fi ;;
    create) echo "${key##*@}" > "$STATE/${5##*/}"; echo "$5" >> "$STATE/writes" ;;
    *) return 1 ;;
  esac
}
export -f docker
echo sha256:old > "$tmp/trackly-frontend:1.0.0"
if bash .github/scripts/promote.sh; then exit 1; fi
test ! -e "$tmp/writes"
rm "$tmp/trackly-frontend:1.0.0"
if ERROR="authorization service not found" bash .github/scripts/promote.sh; then exit 1; fi
test ! -e "$tmp/writes"
bash .github/scripts/promote.sh
bash .github/scripts/promote.sh
test "$(wc -l < "$tmp/writes")" -eq 2
