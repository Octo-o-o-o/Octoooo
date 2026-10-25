import { join, isAbsolute } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { RemoteRecoveryAnchor } from '../apps/gateway/src/adapters/host-transport/remote-recovery.js';
import { writePrivateFileExclusive, readPrivateFileSync } from '../apps/gateway/src/private-fs.js';
const [directory,endpoint,tenant,mode]=process.argv.slice(2);
if(!directory||!isAbsolute(directory)||!endpoint||!tenant||!['append','read'].includes(mode??''))throw new Error('Expected private bootstrap directory, non-loopback HTTPS endpoint, tenant and append/read mode');
const config={kind:'https_authority' as const,endpoint,ca:join(directory,'ca.pem'),cert:join(directory,'client.pem'),key:join(directory,'client.key'),authority_key:join(directory,'authority.pub')};
const path=join(directory,'remote-recovery.json'),bytes=JSON.stringify(config,null,2)+'\n';
if(existsSync(path)){if(readPrivateFileSync(path)!==bytes)throw new Error('Existing recovery configuration differs');}else writePrivateFileExclusive(path,bytes);
const anchor=new RemoteRecoveryAnchor(config),samples:Array<{operation:string;ms:number}>=[];
const measure=async<T>(operation:string,fn:()=>Promise<T>):Promise<T>=>{const start=performance.now();try{return await fn();}finally{samples.push({operation,ms:Math.round((performance.now()-start)*1000)/1000});}};
try{
  const before=await measure('read',()=>anchor.read(tenant));if(!before.complete)throw new Error('Authority incomplete');
  let probeId:string|null=null;
  if(mode==='append'){
    probeId='integration-validation:'+randomUUID();const value={format:'anyvia.recovery.acceptance-probe/1',publicDeterministicData:true,meaning:'bounded cross-machine mTLS and CAS validation'};
    const first=await measure('append',()=>anchor.append(tenant,probeId!,value)),same=await measure('duplicate',()=>anchor.append(tenant,probeId!,value));
    if(JSON.stringify(first)!==JSON.stringify(same))throw new Error('Duplicate append changed original receipt');
  }
  const after=await measure('read_after',()=>anchor.read(tenant));if(!after.complete||BigInt(after.sequence)<BigInt(before.sequence)||probeId&&after.records.filter(r=>r.id===probeId).length!==1)throw new Error('Authority head or occurrence mismatch');
  console.log(JSON.stringify({format:'anyvia.recovery.cross-machine-check/1',status:'PASS',observedAt:new Date().toISOString(),endpoint,tenant,mode,sequence:after.sequence,recordCount:after.records.length,probeId,authorityPublicSha256:createHash('sha256').update(readFileSync(config.authority_key)).digest('hex'),samples,modelCalls:0,soakElapsedMs:0}));
}finally{anchor.close();}
