"""Evidence runner regressions; all commands/data use a disposable Git directory."""
import contextlib
import importlib.util
import io
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

MODULE_PATH = pathlib.Path(__file__).resolve().parents[1] / "scripts/run-upgrade-check.py"
spec = importlib.util.spec_from_file_location("upgrade_check_runner", MODULE_PATH)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class UpgradeCheckRunnerTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="anyvia-check-runner-")
        self.root = pathlib.Path(self.temporary.name)
        subprocess.run(["git", "init", "--quiet", str(self.root)], check=True)
        self.write(".gitignore", "dist/\napps/*/dist/\nprotocol/generated/\ndocs/contracts/\n")
        self.write("src/main.ts", "export const value = 1;\n")

    def tearDown(self):
        self.temporary.cleanup()

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def run_check(self, command):
        previous_root, previous_argv = runner.ROOT, sys.argv
        try:
            runner.ROOT = self.root
            sys.argv = [str(MODULE_PATH), "fixture", *command]
            output = io.StringIO()
            with contextlib.redirect_stdout(output), self.assertRaises(SystemExit) as status:
                runner.main()
            summary = json.loads(output.getvalue())
            report = json.loads((self.root / summary["evidence"] / "result.json").read_text(encoding="utf-8"))
            return status.exception.code, report
        finally:
            runner.ROOT, sys.argv = previous_root, previous_argv

    def test_production_contract_mirror_changes_source_even_when_ignored(self):
        paths = ["docs/contracts/example.schema.json", "docs/api-entrypoints.json", "docs/third-party-licenses/index.json",
                 "docs/third-party-licenses/NOTICE.txt", "docs/architecture-delivery.md", "docs/asset-rights-inventory.json"]
        for path in paths:
            with self.subTest(path=path):
                self.write(path, '{"version":1}')
                before = runner.fingerprint(self.root)
                self.write(path, '{"version":2}')
                after = runner.fingerprint(self.root)
                self.assertIn(path, before["files"])
                self.assertNotEqual(before["sha256"], after["sha256"])

    def test_ignored_compiled_outputs_have_separate_fingerprint(self):
        paths = ["dist/index.js", "apps/gateway/dist/index.js", "apps/web/dist/device/index.html", "protocol/generated/node/types.js",
                 "artifacts/windows-native/anyvia-private-fs.node", "artifacts/windows-native/anyvia-decoder.exe"]
        for path in paths:
            self.write(path, "old")
        source_before = runner.fingerprint(self.root)
        before = runner.artifact_fingerprint(self.root)
        for path in paths:
            self.assertIn(path, before["files"])
            self.assertNotIn(path, source_before["files"])
        for path in paths:
            previous = runner.artifact_fingerprint(self.root)
            self.write(path, "changed")
            self.assertNotEqual(previous["sha256"], runner.artifact_fingerprint(self.root)["sha256"])
        self.assertEqual(source_before["sha256"], runner.fingerprint(self.root)["sha256"])

    def test_private_runtime_files_are_not_hashed(self):
        private = [".env", "logs/run.log", "data/db.sqlite", "dist/.env.production", "dist/secrets/key", "dist/data/private", "docs/private/notes"]
        for path in private:
            self.write(path, "fixture secret")
        for result in [runner.fingerprint(self.root), runner.artifact_fingerprint(self.root)]:
            self.assertTrue(all(path not in result["files"] for path in private))

    def test_run_reports_artifact_change_and_hashes_output(self):
        self.write("dist/index.js", "old")
        status, report = self.run_check([sys.executable, "-c", "from pathlib import Path; Path('dist/index.js').write_text('new'); print('fixture result')"])
        self.assertEqual(status, 0)
        self.assertFalse(report["sourceChangedDuringCheck"])
        self.assertTrue(report["artifactChangedDuringCheck"])
        self.assertEqual(len(report["outputSha256"]), 64)
        self.assertIn("not a signed RC", report["meaning"])

    def test_missing_executable_still_writes_failure_evidence(self):
        status, report = self.run_check([str(self.root / "missing-executable")])
        self.assertEqual(status, 127)
        self.assertEqual(report["result"], "fail")
        self.assertTrue(report["runnerErrors"])
        self.assertIsNotNone(report["sourceAfter"])


if __name__ == "__main__":
    unittest.main()
