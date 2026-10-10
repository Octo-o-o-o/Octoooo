import {readFileSync,readdirSync,lstatSync,realpathSync} from "node:fs";
import {join,resolve,sep} from "node:path";
import {hashRegularFileNoFollow} from "./private-fs.js";

export interface UpgradeRuntimeTuple {node:string;platform:string;architecture:string;nativeABI:string;}
/** The expected hash must originate in the supervisor's captured release
 * selection. A manifest cannot approve its own signature or compatibility.
 * This verifier proves exact local bytes only, never publisher trust. */
export function verifyUpgradeRuntime(root:string,expectedSha256:string,tuple:UpgradeRuntimeTuple,externalSourceManifest?:string){
 const base=resolve(root);if(realpathSync(base)!==base||!lstatSync(base).isDirectory()||lstatSync(base).isSymbolicLink())throw Error("Runtime directory identity invalid");
 if(!/^[a-f0-9]{64}$/u.test(expectedSha256))throw Error("Runtime manifest pin missing");
 const path=externalSourceManifest===undefined?join(base,"manifest.json"):resolve(externalSourceManifest);
 const comparableBase=process.platform==="win32"?base.toLowerCase():base,comparableManifest=process.platform==="win32"?path.toLowerCase():path;
 if(externalSourceManifest!==undefined&&(path!==externalSourceManifest||comparableManifest===comparableBase||comparableManifest.startsWith(comparableBase+sep)))throw Error("Source observation manifest must be outside the installed image");
 if(lstatSync(path).size>8*1024*1024)throw Error("Runtime manifest too large");
 const before=hashRegularFileNoFollow(path);if(before.sha256!==expectedSha256)throw Error("Runtime manifest changed");
 const manifest=JSON.parse(readFileSync(path,"utf8")) as Record<string,unknown>;
 for(const key of ["node","platform","architecture","nativeABI"] as const)if(manifest[key]!==tuple[key])throw Error("Runtime platform or ABI mismatch");
 if(!manifest.files||typeof manifest.files!=="object"||Array.isArray(manifest.files))throw Error("Runtime file inventory missing");
 const files=manifest.files as Record<string,unknown>,entries=Object.entries(files);if(entries.length===0||entries.length>20000)throw Error("Runtime inventory size invalid");
 for(const [relative,hash] of entries){
  if(!relative||(externalSourceManifest===undefined&&relative==="manifest.json")||relative.includes("\\")||relative.split("/").some(part=>!part||part==="."||part===".."||part.includes(":"))||typeof hash!=="string"||!/^[a-f0-9]{64}$/u.test(hash))throw Error("Runtime inventory path invalid");
  const file=resolve(base,relative);if(!file.startsWith(base+sep))throw Error("Runtime inventory escaped");
  let parent=base;for(const part of relative.split("/")){parent=join(parent,part);if(lstatSync(parent).isSymbolicLink()||realpathSync(parent)!==parent)throw Error("Runtime linked file refused");}
  if(hashRegularFileNoFollow(file).sha256!==hash)throw Error("Runtime file changed");
 }
 let seen=0;
 function walk(directory:string,prefix="",depth=0){if(depth>32)throw Error("Runtime nesting too deep");for(const entry of readdirSync(directory,{withFileTypes:true})){
  if(entry.isSymbolicLink())throw Error("Runtime linked file refused");const name=prefix+entry.name;
  if(entry.isDirectory())walk(join(directory,entry.name),name+"/",depth+1);
  else if(entry.isFile()){if(externalSourceManifest!==undefined||name!=="manifest.json"){if(!Object.hasOwn(files,name))throw Error("Runtime unlisted file refused");seen++;}}
  else throw Error("Runtime special file refused");
 }}
 walk(base);if(seen!==entries.length||hashRegularFileNoFollow(path).sha256!==before.sha256)throw Error("Runtime inventory changed");
 return {root:base,manifestSha256:expectedSha256,tuple:{...tuple},fileCount:seen,publisherVerified:false as const};
}
