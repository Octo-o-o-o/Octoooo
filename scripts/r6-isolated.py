#!/usr/bin/env python3
"""Run candidate checks without inherited Octoooo runtime configuration."""
import os
import pathlib
import sys
root = pathlib.Path(__file__).resolve().parents[1]
env = {k: v for k, v in os.environ.items() if not k.startswith(("OCTO_", "DOTENV_"))}
env["CI"] = "true"
if "PLAYWRIGHT_BROWSERS_PATH" not in env and (root / ".playwright-browsers").is_dir():
    env["PLAYWRIGHT_BROWSERS_PATH"] = str(root / ".playwright-browsers")
os.chdir(root)
os.execvpe(sys.argv[1], sys.argv[1:], env)
