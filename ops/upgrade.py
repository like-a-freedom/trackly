"""Upgrade one existing Trackly Compose deployment. Never recreate the database."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import sys

DC = ["docker", "compose"]
APPS = ["backend", "frontend"]
REV = "org.opencontainers.image.revision"


def require(condition, reason):
    if not condition:
        sys.exit(reason)


def read(*cmd, **kwargs):
    return sp.check_output(cmd, text=True, **kwargs).strip()


def inspect(kind, name):
    return json.loads(read("docker", kind, "inspect", name))[0]


def mount(service, target):
    matches = [v for v in service["volumes"] if v["target"] == target]
    require(len(matches) == 1, f"Expected a direct mount at {target}")
    return matches[0]


def check_storage(config, db, sql, backup):
    service = config["services"]["db"]
    env = service["environment"]
    require(db["Image"] == inspect("image", service["image"])["Id"],
            "Keep the running PostGIS image. Upgrade PostgreSQL separately.")
    major, data, identity, size = sql(
        "SELECT current_setting('server_version_num')::int/10000, current_setting('data_directory'),"
        "system_identifier, pg_database_size(current_database()) FROM pg_control_system()").split("|")
    require(env["TRACKLY_INIT_DB"] == "false" and identity == env["TRACKLY_DB_SYSTEM_ID"],
            "Disable initialization and confirm TRACKLY_DB_SYSTEM_ID")
    target = {"17": "/var/lib/postgresql/data", "18": "/var/lib/postgresql"}.get(major)
    require(target and data == (target if major == "17" else target+"/18/docker"), "Unexpected PGDATA")
    desired = mount(service, target)
    live = [m for m in db["Mounts"] if data == m["Destination"] or data.startswith(m["Destination"]+"/")]
    require(len(live) == 1 and live[0]["Destination"] == target and live[0]["Type"] == desired["type"],
            "Unexpected or overlapping PostgreSQL mounts. Inspect anonymous volumes.")
    source = desired["source"]
    if desired["type"] == "volume":
        source = config["volumes"][source]["name"]
    require(source == (live[0].get("Name") or live[0]["Source"]), "PostgreSQL storage would change")
    require(not backup.exists() and os.access(backup.parent, os.W_OK)
            and shutil.disk_usage(backup.parent).free > int(size), "Supply a fresh backup path with free space")
    available = read("docker", "exec", db["Id"], "df", "-Pk", data).splitlines()[-1].split()[-3]
    require(int(available) * 1024 > int(size), "Insufficient space on PostgreSQL volume")
    return identity


def check_images(services, manifest):
    old = {}
    images = {}
    targets = {}
    for part in ["db", *APPS]:
        cid = read(*DC, "ps", "-aq", part)
        require(cid and "\n" not in cid, f"Expected one existing {part} container")
        old[part] = inspect("container", cid)
        image_id = old[part]["Image"]
        images[part] = {"id": image_id, "digests": inspect("image", image_id)["RepoDigests"]}
    legacy = manifest["upgrade_from"] == "5edffbd2510a731f3276c68b6f24f641e73e8a4b"
    for part in APPS:
        current = old[part]["Config"]["Labels"].get(REV)
        if not current and legacy:
            require(os.getenv(f"TRACKLY_SOURCE_{part.upper()}_ID") == old[part]["Image"],
                    f"Confirm the original legacy {part} image ID")
        else:
            require(current and current == manifest["upgrade_from"], f"Unsupported source revision for {part}")
        image = services[part]["image"]
        target = inspect("image", image)
        targets[part] = target["Id"]
        pinned = manifest[part]
        require((image == pinned and re.fullmatch(r".+@sha256:[0-9a-f]{64}", pinned)) or pinned == target["Id"],
                f"Pin {part} to the release digest")
        require(target["Config"]["Labels"].get(REV) == manifest["revision"], f"Wrong {part} revision")
        require(not services[part].get("entrypoint") and not services[part].get("command"),
                f"Remove the custom {part} command")
    print(f'{manifest["upgrade_from"]} -> {manifest["version"]} ({manifest["revision"]})', flush=True)
    return old, images, targets, legacy


def check_settings(services, old):
    env = services["backend"]["environment"]
    db_env = services["db"]["environment"]
    live_env = dict(item.split("=", 1) for item in old["db"]["Config"]["Env"])
    for key in ["POSTGRES_USER", "POSTGRES_DB", "POSTGRES_PASSWORD"]:
        require(db_env[key] and db_env[key] == live_env.get(key), f"Keep the existing {key}")
    dsn = "postgres://{POSTGRES_USER}:{POSTGRES_PASSWORD}@db:5432/{POSTGRES_DB}".format(**db_env)
    require(env["DATABASE_URL"] == dsn and env["TRACKLY_MIGRATION_MODE"] == "verify", "Check DB target and verify mode")
    require(env["FEATURE_EDITOR"] in ["true", "false"], "Invalid FEATURE_EDITOR")
    google = [env[key].strip() for key in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI")]
    oidc = [env.get(key, "").strip() for key in ("OIDC_ISSUER", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_REDIRECT_URI")]
    for provider in [google, oidc]:
        require(not any(provider) or all(provider), "Incomplete authentication configuration")
    enabled = all(google) or all(oidc)
    secret = env["JWT_SECRET"].strip()
    require(len(secret.encode()) >= 32 if enabled else not secret, "Check JWT_SECRET and provider configuration")
    auth = str(enabled).lower()
    require(os.getenv("EXPECT_AUTH", auth) == auth and os.getenv("EXPECT_EDITOR", env["FEATURE_EDITOR"]) == env["FEATURE_EDITOR"],
            "Feature settings differ from expectations")

    return {"EXPECT_AUTH": auth, "EXPECT_EDITOR": env["FEATURE_EDITOR"],
            "EXPECT_GOOGLE": str(all(google)).lower(), "EXPECT_OIDC_ISSUER": oidc[0]}


def check_proxy(services, old, manifest):
    port = os.getenv("TRACKLY_CADDY_PORT", "80")
    ports = services["frontend"].get("ports", [])
    require(not ports or any(str(p["target"]) == port for p in ports),
            "TRACKLY_CADDY_PORT must match the internal port in Compose")
    proxy = Path(mount(services["frontend"], "/etc/caddy/Caddyfile")["source"])
    require(proxy.is_file(), "Missing Caddyfile")
    previous = os.getenv("TRACKLY_PREVIOUS_CADDYFILE")
    if previous:
        require(Path(previous).is_file() and not proxy.samefile(previous) and os.access(previous, os.R_OK),
                "TRACKLY_PREVIOUS_CADDYFILE must be a separate readable copy")
    for volume in old["frontend"]["Mounts"]:
        if volume["Destination"] == "/etc/caddy/Caddyfile" and Path(volume["Source"]) == proxy:
            require(previous, "Provide TRACKLY_PREVIOUS_CADDYFILE or stage a separate Caddyfile")
    if hashlib.sha256(proxy.read_bytes()).hexdigest() != manifest["sha256"]["frontend/Caddyfile"]:
        print("Checking custom Caddyfile in isolation", flush=True)
        require("wasm-unsafe-eval" in proxy.read_text(), "Update Caddy CSP for routing")
        sp.run(["bash", ".github/scripts/tests/frontend-api.sh", *(services[p]["image"] for p in APPS), proxy],
               env={**os.environ, "POSTGIS_IMAGE": old["db"]["Image"], "EXPECT_AUTH":"false", "EXPECT_EDITOR":"true"}, check=True)
    else:
        require(port == "80", "The stock Caddyfile listens on port 80")
    return previous


def upgrade(args):
    require(args.mode == "check" or args.maintenance, "Close ingress and pass --maintenance for apply")
    require(args.origin == "auto" or re.fullmatch(r"https?://[^/?#@\s]+/?", args.origin), "Supply the frontend origin")
    manifest = json.loads(args.release.read_text())
    schema = max((int(p.name.split("_")[0]) for p in Path("backend/migrations").glob("*.sql")), default=None)
    require(schema is not None and schema == manifest["schema"],
            "Release schema does not match backend/migrations. Use the release checkout.")
    config = json.loads(read(*DC, "config", "--format", "json"))
    services = config["services"]
    old, images, targets, legacy = check_images(services, manifest)
    flags = check_settings(services, old)
    db_env = services["db"]["environment"]
    db = old["db"]["Id"]

    def sql(statement):
        return read("docker", "exec", "-i", db, "psql", "-XAt", "-v", "ON_ERROR_STOP=1",
                    "-U", db_env["POSTGRES_USER"], "-d", db_env["POSTGRES_DB"], input=statement)

    backup = args.backup
    identity = check_storage(config, old["db"], sql, backup)
    if legacy:
        require(sql("SELECT count(*) FROM _sqlx_migrations") == "12", "Expected 12 migrations on 5edffbd")
    previous = check_proxy(services, old, manifest)
    backend = [*DC, "run", "--pull", "never", "--no-deps", "--rm", "-T", "backend"]
    sp.run([*backend, "--check-migrations"], check=True)
    if args.mode == "check":
        print("Preflight passed. No upgrade applied.")
        return

    sp.run([*DC, "stop", "frontend", "backend"], check=True)
    sp.run(["bash", "ops/backup.sh", db, backup], check=True)
    (backup/"containers.json").write_text(json.dumps(old))
    (backup/"target.json").write_text(json.dumps(config))
    (backup/"images.json").write_text(json.dumps(images))
    if previous:
        shutil.copyfile(previous, backup/"Caddyfile")
    else:
        sp.run(["docker", "cp", old["frontend"]["Id"]+":/etc/caddy/Caddyfile", backup/"Caddyfile"], check=True)
    sp.run([*backend, "--migrate"], check=True)
    require(sql("SELECT system_identifier FROM pg_control_system()") == identity and
            sql("SELECT max(version) FROM _sqlx_migrations") == str(manifest["schema"]), "Unexpected database or schema")
    require(sql(Path("ops/data.sql").read_text()) == (backup/"before").read_text().strip(), "Data changed during migration")
    try:
        sp.run([*DC, "up", "-d", "--no-deps", "--force-recreate", "--no-build", "--pull", "never",
                "--wait", "--wait-timeout", "90", *APPS], check=True)
        for part in APPS:
            actual = inspect("container", read(*DC, "ps", "-q", part))
            require(actual["Image"] == targets[part], f"Wrong running {part} image")
        origin = args.origin
        if origin == "auto":
            origin = "http://" + read(*DC, "port", "frontend", os.getenv("TRACKLY_CADDY_PORT", "80"))
        sp.run(["curl", "-fsS", "--retry", "10", "--retry-delay", "1", "--retry-connrefused",
                "--max-time", "5", origin.rstrip("/")+"/health"], check=True)
        sp.run(["bash", ".github/scripts/check-frontend-api.sh", origin],
               env={**os.environ, **flags}, check=True)
        print("Upgrade verified. Check sign-in and a known track before reopening traffic.")
    except BaseException:
        sp.run([*DC, "stop", "frontend", "backend"], check=True)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["check", "apply"])
    parser.add_argument("release", type=Path)
    parser.add_argument("backup", type=Path)
    parser.add_argument("origin")
    parser.add_argument("--maintenance", action="store_true", help="Confirm external traffic and other writers are stopped")
    os.umask(0o077)
    try:
        upgrade(parser.parse_args())
    except (OSError, KeyError, ValueError, sp.CalledProcessError) as error:
        sys.exit(f"Upgrade halted: {error}")
