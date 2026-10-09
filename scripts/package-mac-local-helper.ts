import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
/** Build-only function. NOT executed by this task. Call before signing outer Anyvia.app. */
export function packageMacLocalHelper(contents: string, input: { identity: string; teamId: string; provisioningProfile: string; arch: "arm64" | "x86_64" }) {
  if (process.platform !== "darwin" || !input.identity || input.identity === "-" || !/^[A-Z0-9]{10}$/.test(input.teamId)) throw new Error("Product signing required for Mac local protection");
  const helperId="org.anyvia.gateway.local-unlock", group=`${input.teamId}.com.anyvia.local-unlock`;
  // Decode ONLY an explicitly supplied build profile; never enumerate identities or user Keychain items.
  const decoded=execFileSync("/usr/bin/security",["cms","-D","-i",input.provisioningProfile],{maxBuffer:1024*1024});
  const profile=JSON.parse(execFileSync("/usr/bin/plutil",["-convert","json","-o","-","-"],{input:decoded,maxBuffer:1024*1024}).toString()) as { TeamIdentifier?:string[]; Entitlements?:Record<string,unknown>; ExpirationDate?:string };
  const entitlement=profile.Entitlements;
  if (!profile.TeamIdentifier?.includes(input.teamId) || !entitlement || !Array.isArray(entitlement["keychain-access-groups"]) || !entitlement["keychain-access-groups"].includes(group) || entitlement["com.apple.application-identifier"]!==`${input.teamId}.${helperId}` || !profile.ExpirationDate || Date.parse(profile.ExpirationDate)<=Date.now()) throw new Error("Profile does not explicitly authorize this helper/group");
  const root=join(contents,"Resources","LocalUnlockHelper.app","Contents"), binary=join(root,"MacOS","AnyviaLocalUnlockHelper");
  mkdirSync(join(root,"MacOS"),{recursive:true});cpSync(input.provisioningProfile,join(root,"embedded.provisionprofile"));
  const parent=`anchor apple generic and identifier "org.anyvia.gateway.desktop" and certificate leaf[subject.OU] = "${input.teamId}"`;
  const requirement=`anchor apple generic and identifier "${helperId}" and certificate leaf[subject.OU] = "${input.teamId}"`;
  const native=join("surfaces","desktop","macos","native");
  execFileSync("xcrun",["clang","-target",`${input.arch}-apple-macosx13.0`,"-fobjc-arc","-O2",`-DANYVIA_KEYCHAIN_ACCESS_GROUP=${JSON.stringify(group)}`,`-DANYVIA_PARENT_REQUIREMENT=${JSON.stringify(parent)}`,join(native,"KeychainCore.m"),join(native,"LocalUnlockHelper.m"),"-framework","Foundation","-framework","Security","-framework","LocalAuthentication","-o",binary],{stdio:"pipe"});
  // plutil JSON input avoids interpolation of XML-special characters in future build values.
  const plist=(path:string,value:unknown)=>{const bytes=execFileSync("/usr/bin/plutil",["-convert","xml1","-o","-","-"],{input:JSON.stringify(value)});writeFileSync(path,bytes);};
  plist(join(root,"Info.plist"),{CFBundleIdentifier:helperId,CFBundleExecutable:"AnyviaLocalUnlockHelper",CFBundlePackageType:"APPL",CFBundleVersion:"1",LSMinimumSystemVersion:"13.0"});
  const entitlements=join(root,"local-unlock-entitlements.plist");
  plist(entitlements,{"com.apple.application-identifier":`${input.teamId}.${helperId}`,"keychain-access-groups":[group]});
  execFileSync("/usr/bin/codesign",["--force","--sign",input.identity,"--timestamp","--options","runtime","--entitlements",entitlements,join(root,"..")],{stdio:"pipe"});
  execFileSync("/usr/bin/codesign",["--verify","--strict",join(root,"..")],{stdio:"pipe"});
  writeFileSync(join(contents,"Resources","local-unlock-package.json"),JSON.stringify({helperSHA256:createHash("sha256").update(readFileSync(binary)).digest("hex"),helperRequirement:requirement}));
  // Caller MUST sign outer app after this function, sealing helper manifest/bootstrap/gateway resources.
}
