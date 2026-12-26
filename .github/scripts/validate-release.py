"""Validate release notes. With image digests, emit the deployable pair."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

release = json.load(sys.stdin)["release"]
tag = release["tag_name"]
stable = r"v(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}"
if not re.fullmatch(stable, tag):
    sys.exit("Expected a stable vMAJOR.MINOR.PATCH tag")

notes = re.sub(r"<!--.*?-->", "", release.get("body") or "", flags=re.S)
sources = re.findall(rf"^Upgrade from: ({stable}|[a-f0-9]{{7,40}})[ \t]*\r?$", notes, re.M)
if len(sources) != 1:
    sys.exit("Specify one Upgrade from: vX.Y.Z or legacy commit")
source = sources[0]
rebased = "5edffbd2510a731f3276c68b6f24f641e73e8a4b"
legacy = {rebased, "74a22a6d6f54a76191e8de4dbb098276c3d0c85b"}
if not source.startswith("v") and source not in legacy:
    sys.exit("Specify a previous stable tag or a supported full legacy revision")
sections = re.split(r"^##[ \t]+(.+?)\s*$", notes, flags=re.M)
bodies = dict(zip(sections[1::2], sections[2::2]))
for title in ("Breaking changes", "Migration", "Rollback", "Verification"):
    value = bodies.get(title, "").strip(" \r\n\t-.*_[]`").lower()
    if (not re.search(r"\w", value) or value in {"n/a", "todo", "tbd", "na"}
            or (title != "Breaking changes" and value in {"none", "нет"})):
        sys.exit(f"Missing or empty section: ## {title}")
breaking = bodies["Breaking changes"].strip().lower().rstrip(".") not in {"none", "нет"}
if source.startswith("v"):
    old, new = (tuple(map(int, v[1:].split("."))) for v in (source, tag))
    if new <= old or (breaking and new[0] == old[0]):
        sys.exit("Use a newer version and bump major for breaking changes")

previous = source if source in legacy else subprocess.check_output(
    ["git", "rev-parse", "--verify", "refs/tags/"+source+"^{commit}"], text=True).strip()
if previous == os.getenv("GITHUB_SHA"):
    sys.exit("Release and source revisions must differ")
if "--manifest" in sys.argv:
    env = os.environ
    images = {}
    for part in ("backend", "frontend"):
        digest = env[part.upper()]
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
            sys.exit("Invalid image digest")
        images[part] = f'{env["REGISTRY"]}/trackly-{part}@{digest}'
    files = ["frontend/Caddyfile", "docker-compose.amd64.prod.yaml", "docker-compose.aarch64.prod.yaml"]
    # The rebased production commit has an identical tree in the published history.
    base = "d270248409278d53612adb4195a6f173eb10652c" if previous == rebased else previous
    changes = subprocess.check_output([
        "git", "diff", "--name-only", base, env["GITHUB_SHA"], "--", "backend/migrations/*.sql", "frontend/Caddyfile"
    ], text=True).splitlines()
    print(json.dumps(dict(version=tag, revision=env["GITHUB_SHA"], upgrade_from=previous,
        breaking_changes=breaking, backup_required=True, image_only_rollback=False,
        migration_required=any(p.startswith("backend/migrations/") for p in changes),
        caddy_update_required="frontend/Caddyfile" in changes,
        schema=max(int(p.name.split("_")[0]) for p in Path("backend/migrations").glob("*.sql")),
        sha256={p: hashlib.sha256(Path(p).read_bytes()).hexdigest() for p in files},
        **images), indent=2))
