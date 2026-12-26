#!/usr/bin/env bash
set -euo pipefail
# Freeze the production baseline even on dispatch and the first release.
for base in 74a22a6d6f54a76191e8de4dbb098276c3d0c85b "${BASE_SHA:-}"; do
  [[ -n "$base" && ! "$base" =~ ^0+$ ]] || continue
  # Same tree as the production image, reachable after the rebase.
  if [[ $base == 5edffbd2510a731f3276c68b6f24f641e73e8a4b ]]; then base=d270248409278d53612adb4195a6f173eb10652c; fi
  git diff --exit-code --no-renames --diff-filter=DMT --name-status "$base" HEAD -- backend/migrations ||
    { echo "Append a new migration instead of editing existing SQL" >&2; exit 1; }
done
