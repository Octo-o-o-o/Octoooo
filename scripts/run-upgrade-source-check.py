#!/usr/bin/env python3
"""Reproducible Windows source checks; never installs tools or changes global environment.

Run through run-upgrade-check.py to capture hashed evidence. This is the verified
Node 22 source combination, not certification of the proposed Node 24 release.
"""
import argparse
import hashlib
import json
import os
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("check", choices=("gate", "full", "browser", "native"), default="gate", nargs="?")
    parser.add_argument("--node")
    parser.add_argument("--pnpm")
    args = parser.parse_args()
    if os.name != "nt":
        raise SystemExit("This source profile is Windows-specific; use the recorded platform's locked runtime.")
    installations = pathlib.Path(os.environ["APPDATA"]) / "fnm/node-versions"
    node = pathlib.Path(args.node) if args.node else installations / "v22.23.4/installation/node.exe"
    pnpm = pathlib.Path(args.pnpm) if args.pnpm else installations / "v24.21.0/installation/node_modules/corepack/dist/pnpm.js"
    for executable in (node, pnpm):
        if not executable.is_file():
            raise SystemExit(f"Missing pinned tool: {executable}")
    profile = json.loads((ROOT / "docs/implementation/2026-10-09/runtime-lock.json").read_text(encoding="utf-8"))["source"]
    for executable, expected in ((node, profile["nodeSha256"]), (ROOT / profile["binding"], profile["bindingSha256"])):
        with executable.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != expected:
            raise SystemExit(f"Source profile binary hash mismatch: {executable}")
    env = {key: value for key, value in os.environ.items()
           if not key.upper().startswith(("OCTO_", "DOTENV_", "NODE_OPTIONS", "ANYVIA_HOME"))}
    git_usr = pathlib.Path(os.environ["LOCALAPPDATA"]) / "Programs/Git/usr/bin"
    if not (git_usr / "openssl.exe").is_file():
        git_usr = pathlib.Path(os.environ["ProgramFiles"]) / "Git/usr/bin"
    if not (git_usr / "openssl.exe").is_file():
        raise SystemExit("Missing OpenSSL for TLS regression; install/locate the documented Git tools first.")
    env["PATH"] = os.pathsep.join((str(node.parent), str(git_usr), env.get("PATH", "")))
    env.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(ROOT / ".playwright-browsers"))
    env["CI"] = "true"
    if subprocess.check_output([str(node), "--version"], env=env, text=True).strip() != "v22.23.4":
        raise SystemExit("Wrong Node source profile; expected 22.23.4.")
    if subprocess.check_output([str(node), str(pnpm), "--version"], env=env, text=True).strip() != "11.20.0":
        raise SystemExit("Wrong pnpm source profile; expected 11.20.0.")
    if args.check in ("full", "native"):
        llvm = ROOT / "artifacts/complete-upgrade-toolchain/c-native/clang+llvm-23.1.2-x86_64-pc-windows-msvc"
        compiler = llvm / "bin/clang.exe"
        if not compiler.is_file():
            raise SystemExit("Missing verified portable LLVM; see docs/implementation/2026-10-09/local-c-toolchain.md")
        with compiler.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != "86d0fe0705bc5edbd223fba597b461dedf840a48bb3c59f0a4312a9df4e2d5bd":
            raise SystemExit("Portable C compiler hash mismatch; no tests started.")
        env["CC"] = str(compiler)
        env["PATH"] = os.pathsep.join((str(compiler.parent), str(llvm / "lib/clang/23/lib/windows"), env["PATH"]))
        env["ASAN_OPTIONS"] = "halt_on_error=1"
        env["UBSAN_OPTIONS"] = "halt_on_error=1:print_stacktrace=1"
    checks = {"gate": ["gate"], "browser": ["test:browser:all"], "native": ["test:native"],
              "full": ["gate", "test:tooling", "test:smoke", "test:native", "test:browser:all", "e2e"]}[args.check]
    for check in checks:
        print(f"Running pinned source check: {check}", flush=True)
        result = subprocess.run([str(node), str(pnpm), check], cwd=ROOT, env=env, shell=False)
        if result.returncode:
            raise SystemExit(result.returncode)


if __name__ == "__main__":
    main()
