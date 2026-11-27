#!/usr/bin/env bash
# Heuristic guard against unused public backend declarations (ADR 0013).
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
python3 - "$root/backend/src" <<'PY'
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1])
files = list(root.rglob('*.rs'))
# Import/re-export statements do not invoke a symbol. Remove whole statements,
# including multiline grouped imports, before counting references.
sources = {p: re.sub(r'(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+[^;]+;', '', p.read_text()) for p in files}
declarations = re.compile(r'(?m)^\s*pub\s+(?:async\s+)?(?:fn|struct|enum|type)\s+([A-Za-z_][A-Za-z0-9_]*)')
failed = False
for path, source in sources.items():
    for match in declarations.finditer(source):
        symbol = match.group(1)
        pattern = re.compile(r'\b' + re.escape(symbol) + r'\b')
        if sum(len(pattern.findall(text)) for text in sources.values()) <= 1:
            print(f'ORPHAN: {path.relative_to(root)}::{symbol} — no references')
            failed = True
if failed:
    sys.exit(1)
print('No orphaned backend exports found.')
PY
