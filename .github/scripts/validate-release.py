"""Validate the GitHub release event before publishing Trackly images."""
import json
import re
import sys

release = json.load(sys.stdin)["release"]
if not re.fullmatch(r"v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}", release["tag_name"], re.ASCII):
    sys.exit("Expected a stable vMAJOR.MINOR.PATCH tag")

notes = re.sub(r"<!--.*?-->", "", release.get("body") or "", flags=re.S)
sections = re.split(r"^##[ \t]+(.+?)\s*$", notes, flags=re.M)
populated = {title for title, body in zip(sections[1::2], sections[2::2]) if body.strip()}
for required in ("Breaking changes", "Migration", "Rollback", "Verification"):
    if required not in populated:
        sys.exit(f"Missing or empty section: ## {required}")
