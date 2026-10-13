import { it, expect } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, linkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProtectedWorkspace, safeRelativePath, workspaceReturnPolicy } from "../apps/agent-host/src/workspace.js";

it("A20 protected descriptors reject intermediate symlinks, hardlinks, traversal and patch-only writeback", () => {
  if (process.platform === "win32") { expect(() => new ProtectedWorkspace("C:\\synthetic")).toThrow("CAPABILITY_UNVERIFIED"); return; }
  const root = mkdtempSync(join(tmpdir(), "anyvia-workspace-test-")); try {
    mkdirSync(join(root, "inside")); mkdirSync(join(root, "outside")); writeFileSync(join(root, "inside/file"), "synthetic"); writeFileSync(join(root, "outside/secret"), "outside"); symlinkSync(join(root, "outside"), join(root, "inside/link")); linkSync(join(root, "inside/file"), join(root, "inside/hardlink"));
    const handle = new ProtectedWorkspace(join(root, "inside")); try { expect(() => handle.read("link/secret")).toThrow("WORKSPACE_CHANGED"); expect(() => handle.read("hardlink")).toThrow("WORKSPACE_CHANGED"); writeFileSync(join(root, "inside/normal"), "clean"); expect(handle.read("normal").bytes.toString()).toBe("clean"); } finally { handle.close(); }
    for (const path of ["../outside/secret", "/etc/passwd", "C:\\secret", "//server/share", "file:stream", "a/%2e%2e/b"]) expect(() => safeRelativePath(path)).toThrow();
    expect(workspaceReturnPolicy("isolated", true)).toEqual({ output: "patch", automatic_writeback: false }); expect(() => workspaceReturnPolicy("shared", true)).toThrow("CAPABILITY_UNVERIFIED");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
