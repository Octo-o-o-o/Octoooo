import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { HostError } from "@anyvia/contracts/host";
const exec=promisify(execFile);

/** Probe for already open handles before the SQLite exclusive transaction and
 * persistent quarantine. An obtainable participating-writer lease alone is
 * insufficient. Neither platform branch terminates a process. */
export async function assertNoSqliteWriters(path:string):Promise<void>{
 if(process.platform==="win32"){
  const quoted="'"+path.replaceAll("'","''")+"'";
  const script=`$ErrorActionPreference='Stop';try{$f=[IO.File]::Open(${quoted},[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None);$f.Dispose();exit 0}catch [IO.IOException]{if(($_.Exception.HResult -band 65535) -in @(32,33)){exit 46};exit 50}catch{exit 50}`;
  try{await exec(join(process.env.SystemRoot??"C:\\Windows","System32/WindowsPowerShell/v1.0/powershell.exe"),["-NoProfile","-NonInteractive","-EncodedCommand",Buffer.from(script,"utf16le").toString("base64")],{timeout:10000,windowsHide:true});}
  catch(error){throw new HostError((error as {code?:unknown}).code===46?"DELIVERY_UNKNOWN":"CAPABILITY_UNVERIFIED");}
  return;
 }
 const result=await exec(process.platform==="darwin"?"/usr/sbin/lsof":"lsof",["-t","--",path],{timeout:10000}).catch(error=>{if(error.code===1)return {stdout:""};throw new HostError("CAPABILITY_UNVERIFIED");});
 if(result.stdout.trim())throw new HostError("DELIVERY_UNKNOWN");
}
