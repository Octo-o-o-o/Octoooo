import { buildDelivery } from "./build-delivery.js";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

if (process.platform !== "win32" || process.arch !== "x64" || process.version !== "v22.23.2") throw new Error("Windows x64 Node 22.23.2 required");
const directory = await buildDelivery();
const stage = resolve("artifacts/windows-stage");
mkdirSync(stage, { recursive: true });
cpSync(join(directory, "gateway"), join(stage, "gateway"), { recursive: true });
cpSync(join(directory, "web"), join(stage, "gateway/web"), { recursive: true });
cpSync(join(directory, "THIRD_PARTY_NOTICES.txt"), join(stage, "THIRD_PARTY_NOTICES.txt"));
cpSync("artifacts/windows-native/anyvia-private-fs.node", join(stage, "gateway/runtime/anyvia-private-fs.node"));
cpSync("artifacts/windows-tools/node/node-v22.23.2-win-x64/node.exe", join(stage, "node.exe"));
cpSync("artifacts/windows-tools/node/node-v22.23.2-win-x64/LICENSE", join(stage, "NODE-LICENSE.txt"));
const metadata = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
writeFileSync(join(stage, "gateway/package.json"), JSON.stringify({name:"@anyvia/windows-gateway",version:metadata.version,type:"module",anyviaRuntime:{platform:process.platform,arch:process.arch,abi:process.versions.modules}},null,2));
mkdirSync("artifacts/windows-validation", { recursive: true });
writeFileSync("artifacts/windows-validation/delivery-source.json", JSON.stringify({ directory, stage }, null, 2));
console.log(stage);
