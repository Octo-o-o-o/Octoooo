#!/usr/bin/env python3
"""Run candidate checks without inherited Octoooo runtime configuration."""
import os
import pathlib
import sys
import subprocess
import shutil
root = pathlib.Path(__file__).resolve().parents[1]
env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("OCTO_", "DOTENV_", "NODE_OPTIONS", "ANYVIA_HOME"))}
env["CI"] = "true"
if "PLAYWRIGHT_BROWSERS_PATH" not in env and (root / ".playwright-browsers").is_dir():
    env["PLAYWRIGHT_BROWSERS_PATH"] = str(root / ".playwright-browsers")
os.chdir(root)
if os.name == "nt":
    command = shutil.which(sys.argv[1])
    if command is None:
        raise SystemExit("Required command not found")
    raise SystemExit(subprocess.run([command, *sys.argv[2:]], env=env, shell=False).returncode)
os.execvpe(sys.argv[1], sys.argv[1:], env)
