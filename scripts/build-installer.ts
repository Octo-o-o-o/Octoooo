import { pathToFileURL } from "node:url";
import { runtimePackages, sqliteBinding } from "./native-runtime.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDelivery } from "./build-delivery.js";

export async function buildInstaller(): Promise<{ directory: string; tarball: string }> {
  if (!["darwin", "linux"].includes(process.platform) || process.versions.node.split(".")[0] !== "22") {
    throw new Error("目前安装候选仅支持 macOS/Linux + Node 22；Windows 私有文件权限尚未验收");
  }
  const directory = await buildDelivery();
  const stage = join(directory, "npm");
  mkdirSync(stage);
  cpSync(join(directory, "gateway"), stage, { recursive: true });
  cpSync(join(directory, "web"), join(stage, "web"), { recursive: true });
  cpSync(join(directory, "THIRD_PARTY_NOTICES.txt"), join(stage, "THIRD_PARTY_NOTICES.txt"));
  cpSync("docs/architecture-delivery.md", join(stage, "README.md"));
  chmodSync(join(stage, "runtime/installer.mjs"), 0o755);
  const bundled = [...runtimePackages().keys()];
  const dependencies = Object.fromEntries(bundled.map((name) => [name,
    (JSON.parse(readFileSync(join(stage, "node_modules", name, "package.json"), "utf8")) as { version: string }).version]));
  // npm applies the bundled dependency's own files allowlist as well.
  const sqliteMetadataPath = join(stage, "node_modules/better-sqlite3/package.json");
  const sqliteMetadata = JSON.parse(readFileSync(sqliteMetadataPath, "utf8")) as { files: string[] };
  readFileSync(sqliteBinding(join(stage, "node_modules/better-sqlite3")));
  sqliteMetadata.files.push("build/Release/better_sqlite3.node");
  writeFileSync(sqliteMetadataPath, JSON.stringify(sqliteMetadata, null, 2));
  writeFileSync(join(stage, "package.json"), JSON.stringify({
    name: "@anyvia/gateway-local", version: "0.1.0-local.1", private: true, type: "module",
    description: "Anyvia local gateway installation candidate", license: "UNLICENSED",
    bin: { anyvia: "runtime/installer.mjs" }, engines: { node: ">=22.13 <23" },
    os: [process.platform], cpu: [process.arch], dependencies, bundleDependencies: bundled,
    files: ["runtime", "docs/contracts", "devices.yaml", "web", "THIRD_PARTY_NOTICES.txt"],
    anyviaRuntime: { platform: process.platform, arch: process.arch, abi: process.versions.modules },
  }, null, 2));
  const packed = JSON.parse(execFileSync("npm", ["pack", "--ignore-scripts", "--json"], { cwd: stage, encoding: "utf8", timeout: 60000 })) as Array<{ filename: string }>;
  const tarball = join(stage, packed[0]!.filename);
  writeFileSync(join(stage, "SHA256SUMS"), `${createHash("sha256").update(readFileSync(tarball)).digest("hex")}  ${packed[0]!.filename}\n`);
  return { directory, tarball };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await buildInstaller()));
