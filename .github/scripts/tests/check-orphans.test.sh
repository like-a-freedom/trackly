#!/usr/bin/env bash
set -eu
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/.github/scripts" "$root/backend/src"
cp "$(dirname "$0")/../check-orphans.sh" "$root/.github/scripts/check-orphans.sh"
cat > "$root/backend/src/lib.rs" <<'RS'
pub mod feature;
pub use feature::{
    forgotten,
};
RS
cat > "$root/backend/src/feature.rs" <<'RS'
pub async fn forgotten() {}
RS
if bash "$root/.github/scripts/check-orphans.sh" > "$root/result"; then
  echo 'unused async export was not detected' >&2
  exit 1
fi
if ! grep -q 'forgotten' "$root/result"; then
  cat "$root/result" >&2
  exit 1
fi
cat >> "$root/backend/src/lib.rs" <<'RS'
pub async fn use_feature() { forgotten().await; }
RS
# Give the fixture's public entry point a real reference as well.
echo 'async fn invoke() { use_feature().await; }' >> "$root/backend/src/lib.rs"
bash "$root/.github/scripts/check-orphans.sh" > "$root/result"
