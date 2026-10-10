import {readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive} from "../apps/gateway/src/private-fs.js";
import {captureOriginalRuntimeObservation} from "../apps/gateway/src/upgrade-source-observation.js";
import {verifyUpgradeRuntime} from "../apps/gateway/src/upgrade-runtime-manifest.js";
const tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
it("UPGRADE.T11.400 original image inventory is captured outside the image without changing its files or claiming publisher trust",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-source-observation-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const root=join(home,"installed-image"),output=join(home,"receipts","source.json");ensurePrivateDirectory(root);writePrivateFileExclusive(join(root,"worker.js"),"PUBLIC already-installed worker");
 try{
  const before=readFileSync(join(root,"worker.js")),names=readdirSync(root);const receipt=captureOriginalRuntimeObservation(root,output,tuple);
  expect(receipt.publisherVerified).toBe(false);expect(receipt.purpose).toBe("observed-current-bootstrap-not-publisher-trust");expect(receipt.fileCount).toBe(1);
  expect(readFileSync(join(root,"worker.js"))).toEqual(before);expect(readdirSync(root)).toEqual(names);
  expect(()=>captureOriginalRuntimeObservation(root,output,tuple)).toThrow();
  expect(()=>captureOriginalRuntimeObservation(root,join(root,"forbidden.json"),tuple)).toThrow("must not modify");
  if(process.platform==="win32")expect(()=>captureOriginalRuntimeObservation(root,join(root.toLowerCase(),"case-alias.json"),tuple)).toThrow("must not modify");
 }finally{rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.401 external source receipt authenticates an existing manifest-named file instead of silently excluding it",()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-source-manifest-file-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const root=join(home,"image"),output=join(home,"receipt.json");ensurePrivateDirectory(root);writePrivateFileExclusive(join(root,"manifest.json"),"PUBLIC original image metadata");
 try{
  const receipt=captureOriginalRuntimeObservation(root,output,tuple);expect(verifyUpgradeRuntime(root,receipt.manifestSha256,tuple,output).fileCount).toBe(1);
  writeFileSync(join(root,"manifest.json"),"PUBLIC changed image metadata");
  expect(()=>verifyUpgradeRuntime(root,receipt.manifestSha256,tuple,output)).toThrow("file changed");
 }finally{rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
