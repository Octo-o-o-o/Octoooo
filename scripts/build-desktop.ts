import {packageMacMcpCredentials} from "./package-mac-mcp-credentials.js";
import { packagePrivateDescriptors } from "./package-private-fds.js";
import { packageMacLocalHelper } from "./package-mac-local-helper.js";
import { pathToFileURL } from "node:url";
import { sqliteBinding } from "./native-runtime.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildInstaller } from "./build-installer.js";

export async function buildDesktop(): Promise<{ app: string; dmg: string; directory: string }> {
  if (process.platform !== "darwin" || !["arm64", "x64"].includes(process.arch)) throw new Error("Desktop build requires macOS arm64/x64");
  const identity = process.env.ANYVIA_SIGN_IDENTITY;
  if (identity && !identity.startsWith("Developer ID Application:")) throw new Error("Use an explicit Developer ID Application identity");
  const version = "22.23.2";
  const archive = `node-v${version}-darwin-${process.arch}.tar.gz`;
  const cache = resolve("artifacts/node-runtime-cache"); mkdirSync(cache, { recursive: true });
  const base = `https://nodejs.org/dist/v${version}/`;
  const hashes = await fetch(base + "SHASUMS256.txt", { signal: AbortSignal.timeout(60000) });
  if (!hashes.ok) throw new Error("Unable to fetch official Node checksums");
  const checksum = (await hashes.text()).split("\n").find((line) => line.endsWith(`  ${archive}`))?.split(/\s+/u)[0];
  if (!checksum || !/^[a-f0-9]{64}$/u.test(checksum)) throw new Error("Official Node checksum missing");
  const archivePath = join(cache, archive);
  if (!existsSync(archivePath)) {
    const response = await fetch(base + archive, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error("Unable to download official Node runtime");
    writeFileSync(archivePath, Buffer.from(await response.arrayBuffer()));
  }
  if (createHash("sha256").update(readFileSync(archivePath)).digest("hex") !== checksum) throw new Error("Node runtime checksum mismatch; cached archive retained for inspection");
  const installer = await buildInstaller();
  const directory = installer.directory;
  const staging = join(directory, "desktop"); mkdirSync(staging);
  const app = join(staging, "Anyvia.app");
  const contents = join(app, "Contents"); const resources = join(contents, "Resources");
  mkdirSync(join(contents, "MacOS"), { recursive: true }); mkdirSync(resources);
  const extracted = mkdtempSync(join(cache, "extract-"));
  try {
    execFileSync("tar", ["-xzf", archivePath, "-C", extracted], { timeout: 60000 });
    const official = join(extracted, `node-v${version}-darwin-${process.arch}`);
    mkdirSync(join(resources, "node/bin"), { recursive: true });
    cpSync(join(official, "bin/node"), join(resources, "node/bin/node"));
    cpSync(join(official, "LICENSE"), join(resources, "node/LICENSE"));
    cpSync(join(official, "include", "node"), join(directory, "node-headers"), { recursive: true });
  } finally { rmSync(extracted, { recursive: true }); }
  mkdirSync(join(resources, "gateway"));
  execFileSync("tar", ["-xzf", installer.tarball, "--strip-components=1", "-C", join(resources, "gateway")], { timeout: 60000 });
  const arch = process.arch === "x64" ? "x86_64" : "arm64";
  const sources = readdirSync("surfaces/desktop/macos").filter((name) => name.endsWith(".swift") && name !== "McpCredentialLauncher.swift").map((name) => join("surfaces/desktop/macos", name));
  execFileSync("xcrun", ["swiftc", "-swift-version", "5", "-O", "-target", `${arch}-apple-macosx13.0`, ...sources, "-framework", "AppKit", "-framework", "SwiftUI", "-framework", "WebKit", "-framework", "ServiceManagement", "-o", join(contents, "MacOS/Anyvia")], { timeout: 180000, stdio: "pipe" });
  const iconset = join(directory, "AppIcon.iconset"); mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) execFileSync("sips", ["-z", String(size * scale), String(size * scale), "web/icons/icon-512.png", "--out", join(iconset, `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`)], { stdio: "pipe" });
  }
  execFileSync("iconutil", ["-c", "icns", iconset, "-o", join(resources, "AppIcon.icns")], { stdio: "pipe" });
  writeFileSync(join(contents, "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.anyvia.gateway.desktop</string>
<key>CFBundleName</key><string>Anyvia</string><key>CFBundleDisplayName</key><string>Anyvia</string>
<key>CFBundleExecutable</key><string>Anyvia</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleShortVersionString</key><string>0.1.0</string><key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string><key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/><key>NSAllowsArbitraryLoadsInWebContent</key><true/></dict>
</dict></plist>`);
  chmodSync(join(contents, "MacOS/Anyvia"), 0o755);
  const sign = (target: string, entitlements?: string) => execFileSync("codesign", ["--force", "--sign", identity ?? "-",
    ...(identity ? ["--timestamp", "--options", "runtime"] : []), ...(entitlements ? ["--entitlements", entitlements] : []), target], { stdio: "pipe" });
  const nodeEntitlements = join(directory, "node-entitlements.plist");
  writeFileSync(nodeEntitlements, '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>');
  sign(join(resources, "node/bin/node"), identity ? nodeEntitlements : undefined);
  sign(sqliteBinding(join(resources, "gateway/node_modules/better-sqlite3")));
  let privateDescriptorsSHA256: string | null = null;
  const localProfile = process.env.ANYVIA_LOCAL_UNLOCK_PROFILE, localTeam = process.env.ANYVIA_LOCAL_UNLOCK_TEAM_ID;
  if (localProfile || localTeam) {
    if (!localProfile || !localTeam || !identity) throw new Error("Mac local unlock requires explicit product profile, team and signing identity");
    privateDescriptorsSHA256 = packagePrivateDescriptors({ gatewayDirectory: join(resources, "gateway", "runtime"), nativeDirectory: join("surfaces", "desktop", "macos", "native"), nodeIncludeDirectory: join(directory, "node-headers"), arch, identity }).addonSHA256;
    packageMacLocalHelper(contents, { identity, teamId: localTeam, provisioningProfile: localProfile, arch });
  }
  const mcpProfile=process.env.ANYVIA_MCP_KEYCHAIN_PROFILE, mcpTeam=process.env.ANYVIA_MCP_KEYCHAIN_TEAM_ID;
  if(mcpProfile||mcpTeam){if(!mcpProfile||!mcpTeam||!identity)throw new Error("MCP Keychain packaging requires explicit product signing/profile/team");packageMacMcpCredentials(contents,{identity,teamId:mcpTeam,provisioningProfile:mcpProfile,arch,nodeIncludeDirectory:join(directory,"node-headers")});}
  sign(app);
  execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "pipe" });
  symlinkSync("/Applications", join(staging, "Applications"));
  writeFileSync(join(staging, "安装说明.txt"), "把 Anyvia.app 拖入 Applications 后打开。首次选择初始化并启动，再打开完整面板。\n签名及公证状态见发行包旁的 desktop-build.json；只有公证通过并完成验证的制品才可公开分发。\n关闭窗口继续运行；退出停止自有网关。数据保留在 ~/.anyvia。\n不要关闭系统安全保护来安装不可信软件。\n");
  const dmg = join(directory, `Anyvia-0.1.0-${identity ? "signed" : "local"}-${process.arch}.dmg`);
  execFileSync("hdiutil", ["create", "-volname", "Anyvia", "-srcfolder", staging, "-ov", "-format", "UDZO", dmg], { timeout: 120000, stdio: "pipe" });
  if (identity) execFileSync("codesign", ["--force", "--timestamp", "--sign", identity, dmg], { stdio: "pipe" });
  writeFileSync(join(directory, "desktop-build.json"), JSON.stringify({ app, dmg, privateDescriptorsSHA256, nodeVersion: version, nodeArchiveSha256: checksum, dmgSha256: createHash("sha256").update(readFileSync(dmg)).digest("hex"), platform: process.platform, architecture: process.arch, adHocSigned: !identity, developerIDSigned: Boolean(identity), signingIdentity: identity ?? null, notarized: false, published: false }, null, 2));
  return { app, dmg, directory };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await buildDesktop()));
