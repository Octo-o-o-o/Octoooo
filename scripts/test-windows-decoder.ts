import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { copyRegularFileNoFollow, ensurePrivateDirectory, writePrivateFileExclusive } from "../src/private-fs.js";

if(process.platform!=="win32")throw new Error("Windows sandbox required");
const root=resolve("artifacts","windows-decoder-"+randomUUID());ensurePrivateDirectory(root);
const outside=join(root,"outside.txt");writeFileSync(outside,"synthetic outside data");
const server=createServer(socket=>{connections++;socket.destroy();});let connections=0;
await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));
const address=server.address();assert(address&&typeof address!=="string");
const results:unknown[]=[];
async function probe(name:string,source:string,check:(result:ReturnType<typeof spawnSync>,elapsed:number)=>void){
  const stage=join(root,name);ensurePrivateDirectory(stage);
  copyRegularFileNoFollow(process.execPath,join(stage,"node.exe"));writePrivateFileExclusive(join(stage,"decode-pack.mjs"),source);writePrivateFileExclusive(join(stage,"inspect-pack.mjs"),"");writePrivateFileExclusive(join(stage,"avatar-limits.mjs"),"");
  const before=Date.now();
  // Self-check mode omits Node's permission flag: these are OS boundary tests.
  const result=spawnSync(resolve("artifacts/windows-native/anyvia-decoder.exe"),[stage,"--self-check"],{encoding:"utf8",env:{...process.env,ANYVIA_TEST_SECRET:"must-not-inherit"},timeout:12_000,windowsHide:true,maxBuffer:65536});
  try{
    check(result,Date.now()-before);
    const phases=[...String(result.stderr).matchAll(/^Anyvia decoder phase=([a-z-]+) elapsedMs=(\d+)\r?\n/gm)].map(match=>({phase:match[1],elapsedMs:Number(match[2])}));
    assert.equal(phases[0]?.phase,"helper-start");
    assert.equal(phases.at(-1)?.phase,"profile-cleanup-end");
    for(let i=1;i<phases.length;i++)assert(phases[i]!.elapsedMs>=phases[i-1]!.elapsedMs);
    assert(phases.some(p=>p.phase==="child-resumed"));
    results.push({name,passed:true,elapsedMs:Date.now()-before,exitCode:result.status,phases});
  }finally{rmSync(stage,{recursive:true,force:true,maxRetries:10,retryDelay:50});}
}
try{
  await probe("os-boundaries",`import fs from 'node:fs';import net from 'node:net';
let denied=0;for(const f of [()=>fs.readFileSync(${JSON.stringify(outside)}),()=>fs.writeFileSync(new URL('./write.txt',import.meta.url),'denied')]){try{f()}catch(e){if(['EACCES','EPERM'].includes(e.code))denied++;}}

const network=await new Promise(resolve=>{const s=net.connect(${address.port},'127.0.0.1');s.on('connect',()=>{s.destroy();resolve(false)});s.on('error',()=>resolve(true));setTimeout(()=>{s.destroy();resolve(false)},800).unref();});
if(network)denied++;if(process.env.ANYVIA_TEST_SECRET===undefined)denied++;console.log(JSON.stringify({denied}));process.exit(denied===4?0:1);`,result=>{assert.equal(result.status,0,String(result.stderr));assert.equal(JSON.parse(String(result.stdout)).denied,4);});
  await probe("memory-limit","process.stdout.write('started\\n');const blocks=[];try{for(let i=0;i<512;i++)blocks.push(Buffer.alloc(1024*1024,1));process.exit(0)}catch{process.exit(77)}",result=>{assert.match(String(result.stdout),/started/);assert.notEqual(result.status,0);assert.equal(result.error,undefined);});
  await probe("deadline","process.stdout.write('started\\n');while(true){}",(result,elapsed)=>{assert.match(String(result.stdout),/started/);assert.match(String(result.stderr),/decoder timeout/);assert.notEqual(result.status,0);assert(elapsed<11000);});
  // Give the parent loop a chance to observe any socket mistakenly permitted.
  await new Promise(done=>setTimeout(done,50));assert.equal(connections,0);
  assert.equal(readFileSync(outside,"utf8"),"synthetic outside data");
  mkdirSync("artifacts/windows-validation",{recursive:true});
  writeFileSync("artifacts/windows-validation/windows-decoder.json",JSON.stringify({passed:true,node:process.version,networkConnections:connections,nodePermissionFlagUsed:false,results},null,2));
  console.log(JSON.stringify({passed:true,results}));
}finally{server.close();rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});}
