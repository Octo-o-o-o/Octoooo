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
    # Windows 源码门禁使用同一固定修复运行时，不依赖全局 Node 或隐式 PATH 手工替换。
    runtime = root / "artifacts" / "windows-project-runtime"
    powershell = pathlib.Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    subprocess.run([str(powershell), "-NoProfile", "-File", str(root / "scripts/runtime/install-windows-runtime.ps1"), "-Destination", str(runtime)], check=True, env=env)
    env["PATH"] = str(runtime) + os.pathsep + env.get("PATH", "")
    # Git for Windows ships OpenSSL outside cmd/. Resolve it for this child
    # only, so TLS fixtures do not depend on a manually edited global PATH.
    if shutil.which("openssl", path=env["PATH"]) is None:
        git = shutil.which("git", path=env["PATH"])
        if git:
            git_root = pathlib.Path(git).resolve().parent.parent
            for relative in ("mingw64/bin", "usr/bin"):
                git_tools = git_root / relative
                if (git_tools / "openssl.exe").is_file():
                    env["PATH"] += os.pathsep + str(git_tools)
                    break
    command = shutil.which(sys.argv[1], path=env["PATH"])
    if command is None:
        raise SystemExit("Required command not found")
    if pathlib.Path(command).name.lower() in ("node", "node.exe"):
        command = str(runtime / "node.exe")
    raise SystemExit(subprocess.run([command, *sys.argv[2:]], env=env, shell=False).returncode)
os.execvpe(sys.argv[1], sys.argv[1:], env)
