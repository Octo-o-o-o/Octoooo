#!/usr/bin/env python3
"""Run a check with scoped source/build fingerprints and honest exit evidence.

Usage: python scripts/run-upgrade-check.py NAME EXECUTABLE [ARG ...]
Never pass credentials in arguments. This writes local evidence, not an acceptance verdict.
"""
import datetime
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
ARTIFACT_ROOTS = ("dist", "apps/gateway/dist", "apps/web/dist", "protocol/generated",
                  "packages/client/dist", "packages/connector-api/dist")
ARTIFACT_FILES = ("web/client.js", "apps/web/legacy/client.js",
                  "artifacts/windows-native/anyvia-private-fs.node",
                  "artifacts/windows-native/anyvia-decoder.exe")
# Build/API generators and installer/NOTICE assembly read these production inputs.
# Implementation ledgers and private/recording documents are deliberately outside this scope.
PRODUCTION_DOC_ROOTS = ("docs/contracts", "docs/third-party-licenses")
PRODUCTION_DOC_FILES = ("docs/api-entrypoints.json", "docs/architecture-delivery.md",
                        "docs/asset-rights-inventory.json")


def excluded(name):
    parts = pathlib.PurePosixPath(name).parts
    return any(part.startswith(".env") or part in {"secrets", "credentials", "data", "logs", "node_modules", "__pycache__", ".pytest_cache"}
               for part in parts)


def under(name, prefixes):
    return any(name == prefix or name.startswith(prefix + "/") for prefix in prefixes)


def linked(path):
    return path.is_symlink() or getattr(path, "is_junction", lambda: False)()


def snapshot(root, names):
    files, omitted = {}, []
    for name in sorted(set(names)):
        if not name or excluded(name):
            continue
        path = root / name
        # Never follow an output symlink into private files or an external tree.
        if linked(path) or any(linked(parent) for parent in path.parents if parent != root and root in parent.parents) or not path.resolve().is_relative_to(root.resolve()):
            omitted.append(name)
        elif path.is_file():
            files[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    encoded = json.dumps({"files": files, "omitted": omitted}, sort_keys=True).encode()
    return {"sha256": hashlib.sha256(encoded).hexdigest(), "files": files,
            "omittedLinks": omitted, "completeWithinScope": not omitted}


def tree_names(root, directories):
    for directory in directories:
        base = root / directory
        if linked(base):
            yield directory
            continue
        if not base.is_dir():
            continue
        for folder, directories_here, files in os.walk(base, followlinks=False):
            retained = []
            for name in directories_here:
                path = pathlib.Path(folder) / name
                relative = path.relative_to(root).as_posix()
                if excluded(relative):
                    continue
                if linked(path):
                    yield relative
                else:
                    retained.append(name)
            directories_here[:] = retained
            for name in files:
                yield (pathlib.Path(folder) / name).relative_to(root).as_posix()


def fingerprint(root=None):
    root = pathlib.Path(root or ROOT)
    paths = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=root
    ).decode("utf-8").split("\0")
    names = []
    for name in sorted(set(paths)):
        if not name or (name.startswith("docs/") and not under(name, PRODUCTION_DOC_ROOTS) and name not in PRODUCTION_DOC_FILES) or under(name, ("design-demos", "artifacts", "test-results", *ARTIFACT_ROOTS)) or name in ARTIFACT_FILES:
            continue
        names.append(name)
    names.extend(tree_names(root, PRODUCTION_DOC_ROOTS))
    names.extend(PRODUCTION_DOC_FILES)
    return snapshot(root, names)


def artifact_fingerprint(root=None):
    root = pathlib.Path(root or ROOT)
    result = snapshot(root, [*tree_names(root, ARTIFACT_ROOTS), *ARTIFACT_FILES])
    result["scope"] = [*ARTIFACT_ROOTS, *ARTIFACT_FILES]
    return result


def main():
    if len(sys.argv) < 3:
        raise SystemExit("Usage: run-upgrade-check.py NAME EXECUTABLE [ARG ...]")
    name, *command = sys.argv[1:]
    if not re.fullmatch(r"[a-z0-9-]+", name) or not command:
        raise SystemExit("NAME must use lowercase letters, digits and hyphens; a command is required")
    started = datetime.datetime.now(datetime.timezone.utc)
    destination = ROOT / "test-results/complete-upgrade" / (started.strftime("%Y%m%dT%H%M%S%fZ") + "-" + name)
    destination.mkdir(parents=True)
    before = after = artifact_before = artifact_after = None
    exit_code, runner_errors = 127, []
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("OCTO_", "DOTENV_", "NODE_OPTIONS", "ANYVIA_HOME"))}
    env["CI"] = "true"
    env.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(ROOT / ".playwright-browsers"))
    with (destination / "output.log").open("wb") as log:
        try:
            before, artifact_before = fingerprint(), artifact_fingerprint()
            result = subprocess.run(command, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, shell=False)
            exit_code = result.returncode
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            runner_errors.append(f"check could not complete: {type(error).__name__}")
            log.write((runner_errors[-1] + "\n").encode())
        try:
            after, artifact_after = fingerprint(), artifact_fingerprint()
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            runner_errors.append(f"after snapshot failed: {type(error).__name__}")
            log.write((runner_errors[-1] + "\n").encode())
            if exit_code == 0:
                exit_code = 127
    ended = datetime.datetime.now(datetime.timezone.utc)
    try:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, stderr=subprocess.DEVNULL).decode().strip()
    except (OSError, subprocess.SubprocessError):
        head = None
    report = {"schemaVersion": 1, "name": name, "command": command, "startedAt": started.isoformat(),
              "endedAt": ended.isoformat(), "exitCode": exit_code,
              "result": "pass" if exit_code == 0 else "fail", "platform": sys.platform,
              "baselineHead": head,
              "sourceChangedDuringCheck": before["sha256"] != after["sha256"] if before and after else None,
              "artifactChangedDuringCheck": artifact_before["sha256"] != artifact_after["sha256"] if artifact_before and artifact_after else None,
              "sourceBefore": before, "sourceAfter": after,
              "artifactBefore": artifact_before, "artifactAfter": artifact_after,
              "runnerErrors": runner_errors,
              "meaning": "Command result with scoped source and build-output hashes, not a signed RC or complete installation attestation. Changes, missing snapshots or omitted links invalidate a frozen-candidate claim; no real provider/device acceptance is inferred.",
              "outputSha256": hashlib.sha256((destination / "output.log").read_bytes()).hexdigest()}
    (destination / "result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"evidence": str(destination.relative_to(ROOT)), "exitCode": exit_code,
                      "sourceChangedDuringCheck": report["sourceChangedDuringCheck"],
                      "artifactChangedDuringCheck": report["artifactChangedDuringCheck"]}))
    raise SystemExit(exit_code)


if __name__ == "__main__":
    main()
