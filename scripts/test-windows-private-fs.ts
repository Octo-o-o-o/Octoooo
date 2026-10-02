import assert from "node:assert/strict";
import { inspect } from "node:util";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { appendPrivateFile, assertExistingDedicatedDirectory, assertSafeWritableFile, ensurePrivateDirectory, finalizePrivateSqlite, inspectPersistentPath, readPrivateFileSync, writePrivateFileExclusive } from "../src/private-fs.js";
import Database from "better-sqlite3";
import { lstatSync as privateLstatSync } from "../src/windows-private-fs.js";

if (process.platform !== "win32") throw new Error("Requires Windows NTFS");
const root = resolve("artifacts", `windows-acl-${randomUUID()}`);
const results: Array<{name:string;passed:boolean;error?:string}> = [];
function check(name:string, fn:()=>void) { try {fn();results.push({name,passed:true});} catch(error) {results.push({name,passed:false,error:inspect(error, { depth: 6 })});} }
ensurePrivateDirectory(root);
function secureNewGeneratedPath(path:string,mode:number){execFileSync(process.execPath,["--input-type=module","-e","import {secureNewGeneratedPath} from './scripts/windows-private-io.mjs';secureNewGeneratedPath(process.argv[1],Number(process.argv[2]));",path,String(mode)],{stdio:"pipe"});}
check("protected-owner-only-directory-and-file",()=>{
  const file=join(root,"secret.txt");writePrivateFileExclusive(file,"synthetic");assert.equal(readPrivateFileSync(file),"synthetic");assertSafeWritableFile(file);
  const ps=join(root,"inspect-acl.ps1");
  writeFileSync(ps, "param([string]$Target)\n$a=Get-Acl -LiteralPath $Target;@{protected=$a.AreAccessRulesProtected;owner=$a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value;current=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;defaultOwner=[System.Security.Principal.WindowsIdentity]::GetCurrent().Owner.Value;details=@($a.Access | ForEach-Object {@{sid=$_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value;rights=$_.FileSystemRights.ToString();inherited=$_.IsInherited;flags=$_.InheritanceFlags.ToString();propagation=$_.PropagationFlags.ToString()}});rules=@($a.Access | ForEach-Object {$_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value})}|ConvertTo-Json -Compress");
  const report=JSON.parse(execFileSync("pwsh.exe",["-NoProfile","-NonInteractive","-File",ps,file],{encoding:"utf8"}));
  assert.equal(report.protected,true);assert.equal(report.owner,report.current);assert.deepEqual([...new Set(report.rules)],[report.current]);
});
check("reject-other-users-read-access",()=>{
  const file=join(root,"broad.txt");writePrivateFileExclusive(file,"synthetic");
  execFileSync("icacls.exe",[file,"/grant","*S-1-5-32-545:(R)"],{stdio:"pipe"});
  assert.throws(()=>readPrivateFileSync(file));assert.throws(()=>appendPrivateFile(file,"denied"));assert.equal(readFileSync(file,"utf8"),"synthetic");
});
check("reject-hardlink-without-modifying-either-object",()=>{
  const file=join(root,"hardlink-source");writePrivateFileExclusive(file,"preserved");linkSync(file,join(root,"alias"));
  assert.throws(()=>readPrivateFileSync(file));assert.throws(()=>appendPrivateFile(file,"denied"));assert.equal(readFileSync(file,"utf8"),"preserved");
});
check("reject-junction-ancestors",()=>{
  const target=join(root,"target");ensurePrivateDirectory(target);writePrivateFileExclusive(join(target,"value"),"preserved");
  symlinkSync(target,join(root,"junction"),"junction");
  assert.throws(()=>inspectPersistentPath(join(root,"junction","value")));assert.equal(readPrivateFileSync(join(target,"value")),"preserved");
});
check("reject-unsafe-inherited-directory",()=>{
  const directory=join(root,"inherited");mkdirSync(directory);assert.throws(()=>assertExistingDedicatedDirectory(directory));
});
check("pin-ancestors-and-file-during-write",()=>{
  const directory=join(root,"pinned");ensurePrivateDirectory(directory);const file=join(directory,"value");writePrivateFileExclusive(file,"first");
  appendPrivateFile(file,"second",{writeSync(fd,buffer,offset,length){assert.throws(()=>renameSync(directory,join(root,"replacement")));assert.throws(()=>renameSync(file,join(directory,"moved")));return writeSync(fd,buffer,offset,length);}});
  assert.equal(readPrivateFileSync(file),"firstsecond");assert.equal(existsSync(join(root,"replacement")),false);
});
check("sqlite-sidecars-owner-acl-and-real-native-abi",()=>{
  const directory=join(root,"sqlite");ensurePrivateDirectory(directory);const path=join(directory,"state.sqlite");writePrivateFileExclusive(path,"");
  const db=new Database(path);try {db.pragma("journal_mode=WAL");db.exec("CREATE TABLE synthetic(value TEXT); INSERT INTO synthetic VALUES ('ok')");assert.throws(()=>readPrivateFileSync(path+"-wal"));const initialWal=privateLstatSync(path+"-wal");assert.throws(()=>finalizePrivateSqlite(path,new Map([[path+"-wal",{path:path+"-wal",dev:initialWal.dev,ino:initialWal.ino}]])));for(const suffix of ["-wal","-shm"]) console.log("synthetic SQLite ACL "+suffix,execFileSync("pwsh.exe",["-NoProfile","-NonInteractive","-File",join(root,"inspect-acl.ps1"),path+suffix],{encoding:"utf8"}).trim());finalizePrivateSqlite(path,new Map());assertSafeWritableFile(path+"-wal");assertSafeWritableFile(path+"-shm");assert.equal((db.prepare("SELECT value FROM synthetic").get() as {value:string}).value,"ok");}finally{db.close();}
});
check("reject-broad-new-sqlite-sidecar-without-adopting-owner",()=>{
  const directory=join(root,"sqlite-broad");ensurePrivateDirectory(directory);const path=join(directory,"state.sqlite");writePrivateFileExclusive(path,"");
  const sidecar=path+"-wal";writeFileSync(sidecar,"preserved");execFileSync("icacls.exe",[sidecar,"/grant","*S-1-5-32-545:(R)"],{stdio:"pipe"});
  const inspectAcl=()=>execFileSync("pwsh.exe",["-NoProfile","-NonInteractive","-File",join(root,"inspect-acl.ps1"),sidecar],{encoding:"utf8"}).trim();
  const before=JSON.parse(inspectAcl());assert.throws(()=>finalizePrivateSqlite(path,new Map()));assert.deepEqual(JSON.parse(inspectAcl()),before);assert.equal(readFileSync(sidecar,"utf8"),"preserved");
});
check("reject-hardlinked-new-sqlite-sidecar",()=>{
  const directory=join(root,"sqlite-linked");ensurePrivateDirectory(directory);const path=join(directory,"state.sqlite");writePrivateFileExclusive(path,"");
  const sidecar=path+"-wal";writePrivateFileExclusive(sidecar,"preserved");linkSync(sidecar,join(directory,"alias"));
  assert.throws(()=>finalizePrivateSqlite(path,new Map()));assert.equal(readFileSync(sidecar,"utf8"),"preserved");
});
check("secure-new-generated-output-directory-and-file",()=>{
  const directory=join(root,"generated-output");mkdirSync(directory);secureNewGeneratedPath(directory,0o700);assertExistingDedicatedDirectory(directory);
  const file=join(directory,"schema.json");writeFileSync(file,"{}");secureNewGeneratedPath(file,0o600);assertSafeWritableFile(file);assert.equal(readPrivateFileSync(file),"{}");
});
check("reject-broad-generated-output-without-modifying",()=>{
  const file=join(root,"broad-schema.json");writeFileSync(file,"preserved");execFileSync("icacls.exe",[file,"/grant","*S-1-5-32-545:(R)"],{stdio:"pipe"});
  const acl=()=>JSON.parse(execFileSync("pwsh.exe",["-NoProfile","-NonInteractive","-File",join(root,"inspect-acl.ps1"),file],{encoding:"utf8"}));const before=acl();
  assert.throws(()=>secureNewGeneratedPath(file,0o600));assert.deepEqual(acl(),before);assert.equal(readFileSync(file,"utf8"),"preserved");
});
check("reject-alternate-data-stream",()=>assert.throws(()=>writePrivateFileExclusive(join(root,"secret.txt:stream"),"denied")));
const report={platform:process.platform,node:process.version,abi:process.versions.modules,root,results,passed:results.every(r=>r.passed),nativeSha256:createHash("sha256").update(readFileSync("artifacts/windows-native/anyvia-private-fs.node")).digest("hex")};
mkdirSync("artifacts/windows-validation",{recursive:true});
writeFileSync("artifacts/windows-validation/windows-acl.json",JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;
