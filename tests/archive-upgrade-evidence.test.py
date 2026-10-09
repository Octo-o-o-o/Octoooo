"""Run: python tests/archive-upgrade-evidence.test.py (isolated synthetic evidence)."""
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("archive_evidence", Path(__file__).resolve().parents[1] / "scripts/archive-upgrade-evidence.py")
archive = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(archive)


class ArchiveEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="anyvia-evidence-test-")
        self.original_root = archive.ROOT
        archive.ROOT = Path(self.temporary.name)
        self.index = archive.ROOT / archive.LEDGER / "evidence-index.json"
        self.index.parent.mkdir(parents=True)
        self.index.write_text(json.dumps({"schemaVersion": 1, "candidate": None, "records": []}), encoding="utf-8")
        (archive.ROOT / archive.SOURCE).mkdir(parents=True)
        self.name = "20261009T112320098446Z-synthetic"

    def tearDown(self):
        archive.ROOT = self.original_root
        self.temporary.cleanup()

    def fixture(self, **overrides):
        directory = archive.ROOT / archive.SOURCE / self.name
        directory.mkdir(exist_ok=True)
        output = b"\x1b[31mfailure\x1b[0m\r\n\xe4\xb8\xad\xe6\x96\x87\r\n"
        result = {"startedAt": "2026-10-09T11:23:20+00:00", "endedAt": "2026-10-09T11:23:29+00:00",
                  "exitCode": 1, "result": "fail", "command": ["node", "synthetic.js"], "platform": "win32",
                  "sourceChangedDuringCheck": True, "artifactChangedDuringCheck": False,
                  "sourceBefore": {"sha256": "a" * 64}, "sourceAfter": {"sha256": "b" * 64},
                  "outputSha256": hashlib.sha256(output).hexdigest()}
        result.update(overrides)
        raw = (json.dumps(result, ensure_ascii=False, indent=3) + "\r\n").encode()
        (directory / "result.json").write_bytes(raw)
        (directory / "output.log").write_bytes(output)
        return directory, raw, output

    def records(self):
        return json.loads(self.index.read_text())["records"]

    def test_exact_bytes_hashes_failure_flags_and_idempotence(self):
        _, raw, output = self.fixture()
        report = archive.archive()
        self.assertEqual(report["added"], [self.name])
        record = self.records()[0]
        self.assertEqual(record["result"], "fail")
        self.assertEqual(record["sourceChangedDuringCheck"], True)
        self.assertEqual(record["artifactChangedDuringCheck"], False)
        self.assertTrue(record["invalidated"])
        self.assertFalse(record["acceptanceEligible"])
        self.assertIsNone(record["candidate"])
        for file, original in zip(record["files"], [raw, output]):
            encoded = (archive.ROOT / file["path"]).read_bytes()
            self.assertEqual(hashlib.sha256(encoded).hexdigest(), file["sha256"])
            self.assertEqual(hashlib.sha256(original).hexdigest(), file["uncompressedSha256"])
            self.assertEqual(gzip.decompress(encoded) if file["encoding"] == "gzip" else encoded, original)
            if file["encoding"] == "gzip":
                self.assertEqual(encoded[4:8], b"\0\0\0\0")
        before = self.index.read_bytes(), self.index.stat().st_mtime_ns
        self.assertEqual(archive.archive()["refreshed"], [])
        self.assertEqual(before, (self.index.read_bytes(), self.index.stat().st_mtime_ns))

    def test_deterministic_gzip(self):
        self.assertEqual(archive.deterministic_gzip(b"content"), archive.deterministic_gzip(b"content"))

    def test_transient_windows_reader_keeps_original_until_atomic_replace(self):
        before = self.index.read_bytes()
        replace = archive.os.replace
        seen = []

        def briefly_locked(source, target):
            seen.append(self.index.read_bytes())
            if len(seen) < 3:
                error = PermissionError("synthetic Windows sharing lock")
                error.winerror = 5
                raise error
            replace(source, target)

        with patch.object(archive.os, "replace", side_effect=briefly_locked), patch.object(archive.time, "sleep"):
            archive.atomic_write(archive.LEDGER / "evidence-index.json", b'{"records":[]}\n')
        self.assertEqual(seen, [before, before, before])
        self.assertEqual(self.index.read_bytes(), b'{"records":[]}\n')

    def test_persistent_windows_lock_fails_without_truncating_index(self):
        before = self.index.read_bytes()
        error = PermissionError("synthetic persistent sharing lock")
        error.winerror = 32
        with patch.object(archive.os, "replace", side_effect=error) as replace, patch.object(archive.time, "sleep"):
            with self.assertRaises(PermissionError):
                archive.atomic_write(archive.LEDGER / "evidence-index.json", b'{"records":[]}\n')
        self.assertEqual(replace.call_count, 6)
        self.assertEqual(self.index.read_bytes(), before)
        self.assertEqual(list(self.index.parent.glob('.evidence-*')), [])

    def test_unfinished_not_archived(self):
        self.fixture(endedAt=None, exitCode=None)
        self.assertEqual(archive.archive()["pending"], [self.name])
        self.assertEqual(self.records(), [])

    def test_log_tampering_rejected(self):
        directory, _, _ = self.fixture()
        (directory / "output.log").write_bytes(b"altered")
        self.assertIn("log hash", archive.archive()["errors"][0]["error"])
        self.assertEqual(self.records(), [])

    def test_archive_tampering_not_overwritten(self):
        self.fixture()
        archive.archive()
        target = archive.ROOT / self.records()[0]["files"][1]["path"]
        target.write_bytes(b"tampered")
        self.assertIn("archive hash", archive.archive()["errors"][0]["error"])
        self.assertEqual(target.read_bytes(), b"tampered")

    def test_changed_source_result_not_overwritten(self):
        self.fixture()
        archive.archive()
        before = self.index.read_bytes()
        self.fixture(exitCode=0, result="pass")
        self.assertIn("immutable evidence", archive.archive()["errors"][0]["error"])
        self.assertEqual(before, self.index.read_bytes())

    def test_missing_historical_flags_remain_unknown(self):
        directory, _, _ = self.fixture()
        result = json.loads((directory / "result.json").read_text())
        del result["artifactChangedDuringCheck"]
        (directory / "result.json").write_text(json.dumps(result))
        archive.archive()
        self.assertIsNone(self.records()[0]["artifactChangedDuringCheck"])

    def test_reject_escape_paths_and_inconsistent_pass(self):
        with self.assertRaises(ValueError):
            archive.guarded(Path("../outside"))
        self.fixture(result="pass", exitCode=1)
        self.assertIn("inconsistent", archive.archive()["errors"][0]["error"])

    def test_symlink_source_refused(self):
        target = archive.ROOT / "outside"
        target.mkdir()
        link = archive.ROOT / archive.SOURCE / self.name
        try:
            link.symlink_to(target, target_is_directory=True)
        except OSError as error:
            self.skipTest(f"symlink creation unavailable: {error}")
        self.assertIn("links are forbidden", archive.archive()["errors"][0]["error"])
        self.assertEqual(self.records(), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
