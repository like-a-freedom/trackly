#!/usr/bin/env bash
# Check both names before assigning either. The release manifest is the commit point.
set -euo pipefail
version=${GITHUB_REF_NAME#v}
lookup() {
  local result
  if result=$(docker buildx imagetools inspect --format '{{.Manifest.Digest}}' "$1" 2>&1); then
    [[ -n "$result" ]] || return 1
    echo "$result"
  elif [[ "$result" != "ERROR: $1: not found" ]]; then
    echo "$result" >&2
    return 1
  fi
}
for part in backend frontend; do
  image="$REGISTRY/trackly-$part"
  digest=$BACKEND
  if [ "$part" = frontend ]; then digest=$FRONTEND; fi
  current=$(lookup "$image:$version")
  if [ -n "$current" ] && [ "$current" != "$digest" ]; then
    echo "Refusing to overwrite $image:$version" >&2
    exit 1
  fi
done
for part in backend frontend; do
  image="$REGISTRY/trackly-$part"
  digest=$BACKEND
  if [ "$part" = frontend ]; then digest=$FRONTEND; fi
  current=$(lookup "$image:$version")
  if [ -z "$current" ]; then
    docker buildx imagetools create -t "$image:$version" "$image@$digest"
  fi
  test "$(lookup "$image:$version")" = "$digest"
done
