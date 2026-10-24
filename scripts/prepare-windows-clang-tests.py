#!/usr/bin/env python3
"""Prepare a pinned official portable Clang fixture; never modify global tools.

The Windows architecture consumer needs both ASan and UBSan. MSVC's ASan alone
does not satisfy that gate. The existing MSVC/Windows SDK remains authoritative.
"""
import hashlib
import json
import pathlib
import shutil
import subprocess
import tarfile
import urllib.request
import uuid

VERSION = "23.1.4"
NAME = f"clang+llvm-{VERSION}-x86_64-pc-windows-msvc"
SHA256 = "854bffcfc84528e0ee92490ff5c178920abd358a79c3e98f053e41e3e8e4c6d2"
SIZE = 901281460
URL = f"https://github.com/llvm/llvm-project/releases/download/llvmorg-{VERSION}/clang%2Bllvm-{VERSION}-x86_64-pc-windows-msvc.tar.xz"
ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "artifacts" / "windows-clang-fixture" / VERSION


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    archive = OUTPUT / f"{NAME}.tar.xz"
    if not archive.exists():
        partial = OUTPUT / f"download-{uuid.uuid4().hex}.partial"
        request = urllib.request.Request(URL, headers={"User-Agent": "Anyvia-private-conformance"})
        size = 0
        with urllib.request.urlopen(request, timeout=60) as response, partial.open("xb") as stream:
            if not response.url.startswith("https://"):
                raise ValueError("Official download must retain HTTPS")
            while block := response.read(1024 * 1024):
                size += len(block)
                if size > SIZE:
                    raise ValueError("Official archive exceeds its pinned size")
                stream.write(block)
        if size != SIZE or digest(partial) != SHA256:
            raise ValueError("Official archive digest mismatch; partial retained")
        partial.rename(archive)
    if archive.stat().st_size != SIZE or digest(archive) != SHA256:
        raise ValueError("Existing fixture archive differs; preserve it for diagnosis")
    destination = OUTPUT / "portable"
    manifest_path = OUTPUT / "manifest.json"
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for name, expected in manifest["files"].items():
            path = destination / name
            if path.is_symlink() or digest(path) != expected:
                raise ValueError("Existing portable compiler changed")
        print(json.dumps({"state": "READY", "manifest": str(manifest_path), "files": len(manifest["files"])}))
        return
    if destination.exists():
        raise ValueError("Incomplete extraction retained; choose/reconcile it explicitly")
    destination.mkdir()
    extracted = []
    total = 0
    with tarfile.open(archive, "r:xz") as bundle:
        for member in bundle:
            path = pathlib.PurePosixPath(member.name)
            if path.is_absolute() or any(part in ("..", ".") or ":" in part or "\\" in part for part in path.parts):
                raise ValueError("Unsafe upstream path")
            if not path.parts or path.parts[0] != NAME:
                raise ValueError("Unexpected official archive root")
            relative = pathlib.PurePosixPath(*path.parts[1:])
            selected = str(relative).startswith("lib/clang/") or str(relative) in ("bin/clang.exe", "bin/clang-cl.exe", "bin/lld-link.exe", "LICENSE.TXT")
            if not selected or member.isdir():
                continue
            # Write regular bytes even if the upstream archive aliases a tool.
            # No links, native output, or dependencies are shared with another repo.
            stream = bundle.extractfile(member)
            if stream is None:
                raise ValueError("Unexpected upstream non-file member")
            total += member.size
            if total > 3 * 1024**3:
                raise ValueError("Portable compiler extraction budget exceeded")
            target = destination.joinpath(*relative.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with stream, target.open("xb") as output:
                shutil.copyfileobj(stream, output)
            extracted.append(str(relative))
    compiler = destination / "bin" / "clang.exe"
    version = subprocess.check_output([str(compiler), "--version"], text=True, timeout=30)
    if VERSION not in version:
        raise ValueError("Compiler self-reported a different version")
    manifest = {"format": "anyvia.test-tool.fixture/1", "version": VERSION, "source": URL,
                "archiveSha256": SHA256, "archiveSize": SIZE,
                "purpose": "Windows C11 ASan+UBSan public consumer conformance; not a product runtime",
                "versionOutput": version,
                "files": {name: digest(destination / name) for name in sorted(extracted)}}
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"state": "READY", "manifest": str(manifest_path), "files": len(extracted)}))


if __name__ == "__main__":
    main()
