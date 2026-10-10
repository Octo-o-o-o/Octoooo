import {randomUUID} from "node:crypto";
import {lstatSync,realpathSync} from "node:fs";
import {basename,dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {acquireHomeMaintenanceLease} from "./home-maintenance-lease.js";
import {captureOriginalRuntimeObservation} from "./upgrade-source-observation.js";

/** Called only by the currently running packaged installer with its own
 * import.meta.url. It observes the whole existing native application including
 * its actual Node executable, not only gateway assets. It neither executes nor
 * authenticates another release. Standalone npm/external Node is unsupported.
 * No Owner/HTTP request may supply gatewayRoot or installerUrl. */
export function currentNativeBootstrapIdentity(gatewayRoot:string,installerUrl:string){
 const gateway=resolve(gatewayRoot),entry=fileURLToPath(installerUrl),node=process.execPath;
 if(gateway!==gatewayRoot||realpathSync(gateway)!==gateway||realpathSync(entry)!==entry||entry!==join(gateway,"runtime","installer.mjs")||!lstatSync(entry).isFile())throw Error("Native bootstrap entry identity unavailable");
 let image:string,expectedNode:string;
 if(process.platform==="win32"){
  if(basename(gateway)!=="gateway")throw Error("Native Windows package layout changed");
  image=dirname(gateway);expectedNode=join(image,"node.exe");
 }else if(process.platform==="darwin"){
  const resources=dirname(gateway),contents=dirname(resources);
  if(basename(gateway)!=="gateway"||basename(resources)!=="Resources"||basename(contents)!=="Contents"||!basename(dirname(contents)).endsWith(".app"))throw Error("Native macOS package layout changed");
  image=dirname(contents);expectedNode=join(resources,"node","bin","node");
 }else throw Error("Native bootstrap observation not implemented on this platform");
 if(node!==expectedNode||realpathSync(node)!==expectedNode||!lstatSync(node).isFile()||lstatSync(node).isSymbolicLink())throw Error("Actual Node executable is outside the captured native image");
 return {root:image,gatewayRoot:gateway,nodeExecutable:expectedNode};
}
export function captureCurrentNativeBootstrap(home:string,gatewayRoot:string,installerUrl:string){
 const identity=currentNativeBootstrapIdentity(gatewayRoot,installerUrl);
 const lease=acquireHomeMaintenanceLease(home);
 try{
  const path=join(resolve(home),"runtime-observations",randomUUID(),"manifest.json");
  const receipt=captureOriginalRuntimeObservation(identity.root,path,{node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!});
  lease.assertCurrent();return {...receipt,gatewayRoot:identity.gatewayRoot,nodeExecutable:identity.nodeExecutable,targetExecutionAuthorized:false as const};
 }finally{lease.close();}
}
