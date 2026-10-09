import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
/** Build-only function. NOT executed by this task. Call before signing outer Anyvia.app. */
export function packageMacMcpCredentials(contents: string, input: { identity: string; teamId: string; provisioningProfile: string; arch: "arm64" | "x86_64"; nodeIncludeDirectory: string }) {
  if (process.platform !== "darwin" || !input.identity || input.identity === "-" || !/^[A-Z0-9]{10}$/.test(input.teamId)) throw new Error("Product signing required for Mac MCP credentials");
  const helperId="org.anyvia.gateway.mcp-credentials", group=`${input.teamId}.com.anyvia.mcp-credentials`;
  // Decode ONLY an explicitly supplied build profile; never enumerate identities or user Keychain items.
  const decoded=execFileSync("/usr/bin/security",["cms","-D","-i",input.provisioningProfile],{maxBuffer:1024*1024});
  const profile=JSON.parse(execFileSync("/usr/bin/plutil",["-convert","json","-o","-","-"],{input:decoded,maxBuffer:1024*1024}).toString()) as { TeamIdentifier?:string[]; Entitlements?:Record<string,unknown>; ExpirationDate?:string };
  const entitlement=profile.Entitlements;
  if (!profile.TeamIdentifier?.includes(input.teamId) || !entitlement || !Array.isArray(entitlement["keychain-access-groups"]) || !entitlement["keychain-access-groups"].includes(group) || entitlement["com.apple.application-identifier"]!==`${input.teamId}.${helperId}` || !profile.ExpirationDate || Date.parse(profile.ExpirationDate)<=Date.now()) throw new Error("Profile does not explicitly authorize this helper/group");
  const resources=join(contents,"Resources"), launcher=join(resources,"McpLauncher.app","Contents");
  mkdirSync(join(launcher,"MacOS"),{recursive:true});mkdirSync(join(launcher,"Resources"),{recursive:true});
  const root=join(launcher,"Resources","McpCredentialHelper.app","Contents"), binary=join(root,"MacOS","AnyviaMcpCredentialHelper");
  mkdirSync(join(root,"MacOS"),{recursive:true});cpSync(input.provisioningProfile,join(root,"embedded.provisionprofile"));
  const parent=`anchor apple generic and identifier "org.anyvia.gateway.mcp-launcher" and certificate leaf[subject.OU] = "${input.teamId}"`;
  const requirement=`anchor apple generic and identifier "${helperId}" and certificate leaf[subject.OU] = "${input.teamId}"`;
  const native=join("surfaces","desktop","macos","native");
  execFileSync("xcrun",["clang","-target",`${input.arch}-apple-macosx13.0`,"-fobjc-arc","-O2",`-DANYVIA_KEYCHAIN_ACCESS_GROUP=${JSON.stringify(group)}`,`-DANYVIA_PARENT_REQUIREMENT=${JSON.stringify(parent)}`,join(native,"McpKeychainCore.m"),join(native,"McpCredentialHelper.m"),"-framework","Foundation","-framework","Security","-framework","LocalAuthentication","-o",binary],{stdio:"pipe"});
  // plutil JSON input avoids interpolation of XML-special characters in future build values.
  const plist=(path:string,value:unknown)=>{const bytes=execFileSync("/usr/bin/plutil",["-convert","xml1","-o","-","-"],{input:JSON.stringify(value)});writeFileSync(path,bytes);};
  plist(join(root,"Info.plist"),{CFBundleIdentifier:helperId,CFBundleExecutable:"AnyviaMcpCredentialHelper",CFBundlePackageType:"APPL",CFBundleVersion:"1",LSMinimumSystemVersion:"13.0"});
  const entitlements=join(root,"mcp-credentials-entitlements.plist");
  plist(entitlements,{"com.apple.application-identifier":`${input.teamId}.${helperId}`,"keychain-access-groups":[group]});
  execFileSync("/usr/bin/codesign",["--force","--sign",input.identity,"--timestamp","--options","runtime","--entitlements",entitlements,join(root,"..")],{stdio:"pipe"});
  execFileSync("/usr/bin/codesign",["--verify","--strict",join(root,"..")],{stdio:"pipe"});
  const addon=join(resources,"gateway","runtime","mcp-private-channel.node");
  execFileSync("xcrun",["clang","-target",`${input.arch}-apple-macosx13.0`,"-fobjc-arc","-O2","-bundle","-undefined","dynamic_lookup","-I",input.nodeIncludeDirectory,`-DANYVIA_PARENT_REQUIREMENT=${JSON.stringify(parent)}`,join(native,"mcp-private-channel.m"),"-framework","Foundation","-framework","Security","-o",addon],{stdio:"pipe"});
  execFileSync("/usr/bin/codesign",["--force","--sign",input.identity,"--timestamp","--options","runtime",addon],{stdio:"pipe"});
  const executable=join(launcher,"MacOS","AnyviaMcpLauncher");
  execFileSync("xcrun",["swiftc","-swift-version","5","-O","-target",`${input.arch}-apple-macosx13.0`,join("surfaces","desktop","macos","McpCredentialLauncher.swift"),join("surfaces","desktop","macos","McpProcessExit.swift"),join("surfaces","desktop","macos","HelperClient.swift"),"-framework","Foundation","-framework","Security","-o",executable],{stdio:"pipe"});
  plist(join(launcher,"Info.plist"),{CFBundleIdentifier:"org.anyvia.gateway.mcp-launcher",CFBundleExecutable:"AnyviaMcpLauncher",CFBundlePackageType:"APPL",CFBundleVersion:"1",LSMinimumSystemVersion:"13.0"});
  const hash=(path:string)=>createHash("sha256").update(readFileSync(path)).digest("hex");
  writeFileSync(join(launcher,"Resources","mcp-package.json"),JSON.stringify({helperSHA256:hash(binary),helperRequirement:requirement,nodeSHA256:hash(join(resources,"node","bin","node")),scriptSHA256:hash(join(resources,"gateway","runtime","cli.mjs")),addonSHA256:hash(addon)}));
  execFileSync("/usr/bin/codesign",["--force","--sign",input.identity,"--timestamp","--options","runtime",join(launcher,"..")],{stdio:"pipe"});
  execFileSync("/usr/bin/codesign",["--verify","--deep","--strict",join(launcher,"..")],{stdio:"pipe"});
  // Outer Anyvia.app signature seals all runtime dependencies and this launcher.
}
