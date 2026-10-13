import { buildDelivery } from "./build-delivery.js";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

if (process.platform !== "win32" || process.arch !== "x64" || process.version !== "v22.23.2") throw new Error("Windows x64 Node 22.23.2 required");
const directory = await buildDelivery();
const stage = resolve("artifacts/windows-stage");
mkdirSync(stage, { recursive: true });
cpSync(join(directory, "gateway"), join(stage, "gateway"), { recursive: true });
cpSync(join(directory, "web"), join(stage, "gateway/web"), { recursive: true });
cpSync(join(directory, "THIRD_PARTY_NOTICES.txt"), join(stage, "THIRD_PARTY_NOTICES.txt"));
cpSync("artifacts/windows-native/anyvia-private-fs.node", join(stage, "gateway/runtime/anyvia-private-fs.node"));
// 构建宿主仍是经过供应商签名验证的官方 Node；产品携带独立、固定摘要的修复运行时。
const runtimePolicy = JSON.parse(readFileSync("scripts/runtime/windows-x64-node22-ipc2.json", "utf8")) as { node_sha256: string; version: string };
const runtimeNode = resolve("artifacts/windows-project-runtime/node.exe");
const digest = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");
if (digest(runtimeNode) !== runtimePolicy.node_sha256 || execFileSync(runtimeNode, ["--version"], { encoding: "utf8" }).trim() !== runtimePolicy.version) throw new Error("Project runtime identity mismatch");
cpSync(runtimeNode, join(stage, "node.exe"));
if (digest(join(stage, "node.exe")) !== runtimePolicy.node_sha256) throw new Error("Staged project runtime changed");
cpSync("scripts/runtime/windows-x64-node22-ipc2.json", join(stage, "PROJECT-NODE-RUNTIME.json"));
cpSync("artifacts/windows-tools/node/node-v22.23.2-win-x64/LICENSE", join(stage, "NODE-LICENSE.txt"));
const metadata = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
writeFileSync(join(stage, "gateway/package.json"), JSON.stringify({name:"@anyvia/windows-gateway",version:metadata.version,type:"module",anyviaRuntime:{platform:process.platform,arch:process.arch,abi:process.versions.modules}},null,2));
mkdirSync("artifacts/windows-validation", { recursive: true });
writeFileSync("artifacts/windows-validation/delivery-source.json", JSON.stringify({ directory, stage }, null, 2));
console.log(stage);
