#!/usr/bin/env python3
"""Archive completed local checks, never assert release acceptance.

Run from any directory: python scripts/archive-upgrade-evidence.py
No path arguments are accepted. Only the fixed repository evidence directories
are read/written; links/junctions are rejected. Existing evidence is immutable.
"""
import datetime
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path("test-results/complete-upgrade")
LEDGER = Path("docs/implementation/2026-10-09")
RUN_ID = re.compile(r"^\d{8}T\d{12}Z-[A-Za-z0-9_-]+$")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def guarded(relative):
    """Validate each component before reading, mkdir, or atomic replacement."""
    relative = Path(relative)
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError("evidence path must be repository relative")
    target = ROOT / relative
    for part in [ROOT, *reversed(target.parents), target]:
        if part != ROOT and ROOT not in part.parents:
            continue
        if part.is_symlink() or getattr(part, "is_junction", lambda: False)():
            raise ValueError(f"evidence links are forbidden: {part}")
    if not target.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError("evidence path escapes repository")
    return target


def atomic_write(relative, data):
    target = guarded(relative)
    guarded(relative.parent).mkdir(parents=True, exist_ok=True)
    # An unchanged rerun does not rewrite bytes or mtime.
    if target.exists() and target.read_bytes() == data:
        return
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, prefix=".evidence-", delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        # Windows readers may briefly deny delete-sharing even while ordinary
        # read/write access works. Retry only this atomic replacement; never
        # truncate the live index or alter permissions to work around a lock.
        for attempt in range(6):
            guarded(relative)
            try:
                os.replace(temporary, target)
                break
            except PermissionError as error:
                if getattr(error, "winerror", None) not in (5, 32) or attempt == 5:
                    raise
                time.sleep(0.05 * (2 ** attempt))
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


def deterministic_gzip(data):
    result = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=result, mtime=0) as stream:
        stream.write(data)
    return result.getvalue()


def archive_file(relative, raw, compress=False):
    target = guarded(relative)
    encoded = deterministic_gzip(raw) if compress else raw
    if target.exists():
        encoded = target.read_bytes()
        if (gzip.decompress(encoded) if compress else encoded) != raw:
            raise ValueError(f"immutable evidence differs from source: {relative}")
    else:
        atomic_write(relative, encoded)
    return {"path": relative.as_posix(), "sha256": sha(encoded),
            "uncompressedSha256": sha(raw), "uncompressedBytes": len(raw),
            "encoding": "gzip" if compress else "identity"}


def completed(result):
    if not result.get("endedAt") or result.get("exitCode") is None:
        return False
    start = datetime.datetime.fromisoformat(result["startedAt"])
    end = datetime.datetime.fromisoformat(result["endedAt"])
    if start.tzinfo is None or end.tzinfo is None or end < start:
        raise ValueError("invalid completed-check timestamps")
    if type(result["exitCode"]) is not int or result.get("result") != ("pass" if result["exitCode"] == 0 else "fail"):
        raise ValueError("inconsistent check result/exit code")
    if not isinstance(result.get("command"), (str, list)) or not result["command"]:
        raise ValueError("missing command")
    for field in ("sourceChangedDuringCheck", "artifactChangedDuringCheck"):
        if field in result and type(result[field]) is not bool:
            raise ValueError(f"invalid {field}")
    return True


def fingerprint(result, name):
    value = result.get(name)
    return value.get("sha256") if isinstance(value, dict) else None


def archive():
    index_path = LEDGER / "evidence-index.json"
    index = json.loads(guarded(index_path).read_text(encoding="utf-8"))
    records = {record["id"]: record for record in index["records"]}
    if len(records) != len(index["records"]):
        raise ValueError("duplicate evidence IDs")
    added, refreshed, pending, errors = [], [], [], []
    source = guarded(SOURCE)
    for directory in sorted(source.iterdir()):
        try:
            relative = SOURCE / directory.name
            guarded(relative)
            if not directory.is_dir():
                continue
            if not RUN_ID.fullmatch(directory.name):
                raise ValueError("invalid check directory name")
            result_path = guarded(relative / "result.json")
            if not result_path.exists():
                pending.append(directory.name)
                continue
            raw_result = result_path.read_bytes()
            result = json.loads(raw_result)
            if not completed(result):
                pending.append(directory.name)
                continue
            output = guarded(relative / "output.log").read_bytes()
            if result.get("outputSha256") and sha(output) != result["outputSha256"]:
                raise ValueError("output log hash differs from runner result")
            previous = records.get(directory.name)
            # Verify all prior archive bindings before extending their metadata.
            for file in (previous or {}).get("files", []):
                file_path = Path(file["path"])
                if not file_path.is_relative_to(LEDGER / "evidence" / directory.name):
                    raise ValueError("prior archive path outside this check")
                if sha(guarded(file_path).read_bytes()) != file["sha256"]:
                    raise ValueError("prior archive hash mismatch")
            destination = LEDGER / "evidence" / directory.name
            files = [archive_file(destination / "result.json.gz", raw_result, compress=True),
                     archive_file(destination / "output.txt", output)]
            record = dict(previous) if previous else {
                "id": directory.name, "kind": "tooling", "requirements": ["W00"], "tests": [],
                "candidate": None, "configVersion": None, "artifactHash": None,
                "runtime": "Not independently recorded; consult command and raw log",
                "historical": True, "invalidated": False, "realEnvironment": False,
            }
            record.update({key: result[key] for key in ("result", "command", "exitCode", "startedAt", "endedAt", "platform")})
            record.update({
                "sourceFingerprint": fingerprint(result, "sourceBefore"),
                "sourceFingerprintAfter": fingerprint(result, "sourceAfter"),
                "artifactFingerprint": fingerprint(result, "artifactBefore"),
                "artifactFingerprintAfter": fingerprint(result, "artifactAfter"),
                "sourceChangedDuringCheck": result.get("sourceChangedDuringCheck"),
                "artifactChangedDuringCheck": result.get("artifactChangedDuringCheck"),
                "runnerErrors": result.get("runnerErrors", []),
                "acceptanceEligible": False,
                "meaning": "Archived local check only; not signed candidate, real-provider/device validation, or requirement acceptance.",
                "files": files, "localRawEvidence": relative.as_posix(),
            })
            if result.get("sourceChangedDuringCheck") or result.get("artifactChangedDuringCheck"):
                record["invalidated"] = True
            if previous is None:
                index["records"].append(record)
                added.append(directory.name)
            elif record != previous:
                index["records"][index["records"].index(previous)] = record
                refreshed.append(directory.name)
            records[directory.name] = record
        except (ValueError, KeyError, TypeError, OSError, EOFError) as error:
            errors.append({"id": directory.name, "error": str(error)})
    atomic_write(index_path, (json.dumps(index, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    return {"added": added, "refreshed": refreshed, "pending": pending, "errors": errors, "records": len(index["records"])}


if __name__ == "__main__":
    if len(sys.argv) != 1:
        raise SystemExit("No path arguments accepted; fixed repository evidence directories only.")
    report = archive()
    print(json.dumps(report, ensure_ascii=False))
    raise SystemExit(1 if report["errors"] else 0)
