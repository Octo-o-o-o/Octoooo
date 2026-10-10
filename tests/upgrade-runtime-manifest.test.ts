import {mkdtempSync,writeFileSync,rmSync,symlinkSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {createHash} from "node:crypto";
import {expect,it} from "vitest";
import {verifyUpgradeRuntime} from "../apps/gateway/src/upgrade-runtime-manifest.js";
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
it("UPGRADE.T11.377 captured runtime inventory rejects changed/unlisted code and mismatched ABI without claiming publisher trust",()=>{
 const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-runtime-"));if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Invalid fixture path");
 const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
 try{const bytes=JSON.stringify({...tuple,signed:true,files:{"worker.js":hash("PUBLIC worker")}});writeFileSync(join(root,"worker.js"),"PUBLIC worker");writeFileSync(join(root,"manifest.json"),bytes);
  const pin=hash(bytes);expect(verifyUpgradeRuntime(root,pin,tuple).publisherVerified).toBe(false);
  expect(()=>verifyUpgradeRuntime(root,pin,{...tuple,nativeABI:"wrong"})).toThrow("ABI mismatch");
  writeFileSync(join(root,"worker.js"),"PUBLIC changed");expect(()=>verifyUpgradeRuntime(root,pin,tuple)).toThrow("file changed");
  writeFileSync(join(root,"worker.js"),"PUBLIC worker");writeFileSync(join(root,"extra.js"),"PUBLIC unlisted");expect(()=>verifyUpgradeRuntime(root,pin,tuple)).toThrow("unlisted");
 }finally{rmSync(root,{recursive:true,force:true});}
});

it.skipIf(process.platform === "win32")("rejects a linked runtime root and linked inventory file even under canonical temporary storage",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-linked-runtime-")),root=join(home,"runtime");mkdirSync(root);
 const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
 try{
  const bytes=JSON.stringify({...tuple,files:{"worker.js":hash("PUBLIC worker")}});
  writeFileSync(join(root,"worker.js"),"PUBLIC worker");writeFileSync(join(root,"manifest.json"),bytes);
  const alias=join(home,"alias");symlinkSync(root,alias,"dir");
  expect(()=>verifyUpgradeRuntime(alias,hash(bytes),tuple)).toThrow("directory identity invalid");
  rmSync(join(root,"worker.js"));writeFileSync(join(home,"outside.js"),"PUBLIC worker");symlinkSync(join(home,"outside.js"),join(root,"worker.js"));
  expect(()=>verifyUpgradeRuntime(root,hash(bytes),tuple)).toThrow("linked file refused");
 }finally{rmSync(home,{recursive:true,force:true});}
});
