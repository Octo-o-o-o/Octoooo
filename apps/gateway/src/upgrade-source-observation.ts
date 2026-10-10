import {lstatSync,readdirSync,realpathSync} from "node:fs";
import {dirname,join,resolve,sep} from "node:path";
import {ensurePrivateDirectory,hashRegularFileNoFollow,writePrivateFileExclusive} from "./private-fs.js";
import {verifyUpgradeRuntime,type UpgradeRuntimeTuple} from "./upgrade-runtime-manifest.js";

/** Observation of the bootstrap image that the native supervisor already
 * owns. Its root comes from the loaded app, never a user's target selection.
 * It does not modify a sealed installed app, mint publisher trust or approve
 * any new executable. New release targets still require W15 verification. */
export function captureOriginalRuntimeObservation(imageRoot:string,destination:string,tuple:UpgradeRuntimeTuple){
 const root=resolve(imageRoot),output=resolve(destination);
 if(root!==imageRoot||realpathSync(root)!==root||lstatSync(root).isSymbolicLink()||!lstatSync(root).isDirectory())throw Error("Original image identity invalid");
 const comparableRoot=process.platform==="win32"?root.toLowerCase():root,comparableOutput=process.platform==="win32"?output.toLowerCase():output;
 if(output!==destination||comparableOutput===comparableRoot||comparableOutput.startsWith(comparableRoot+sep))throw Error("Source observation must not modify the installed image");
 const files:Record<string,string>=Object.create(null) as Record<string,string>;let count=0;
 function walk(directory:string,prefix="",depth=0){
  if(depth>32)throw Error("Original image nesting too deep");
  for(const entry of readdirSync(directory,{withFileTypes:true})){
   const relative=prefix+entry.name,path=join(directory,entry.name);
   if(entry.isSymbolicLink()||realpathSync(path)!==path)throw Error("Original image linked file refused");
   if(entry.isDirectory())walk(path,relative+"/",depth+1);
   else if(entry.isFile()){
    if(++count>20000)throw Error("Original image inventory limit exceeded");
    files[relative]=hashRegularFileNoFollow(path).sha256;
   }else throw Error("Original image special file refused");
  }
 }
 walk(root);if(count===0)throw Error("Original image is empty");
 const content=JSON.stringify({...tuple,purpose:"observed-current-bootstrap-not-publisher-trust",files});if(Buffer.byteLength(content)>8*1024*1024)throw Error("Original image inventory too large");
 ensurePrivateDirectory(dirname(output));writePrivateFileExclusive(output,content);
 const pin=hashRegularFileNoFollow(output).sha256;
 const verified=verifyUpgradeRuntime(root,pin,tuple,output);
 return {...verified,manifestPath:output,purpose:"observed-current-bootstrap-not-publisher-trust" as const};
}
