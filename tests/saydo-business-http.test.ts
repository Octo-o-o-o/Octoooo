import {rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {Gateway} from '../apps/gateway/src/gateway.js';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import type {GatewayConfig} from '../apps/gateway/src/config.js';
for(const [index,transport] of (['node','fastify'] as const).entries())it(`UPGRADE.T04.${917+index} ${transport} SayDo business composition exposes only authenticated platform capability`,async()=>{
 const root=mkdtempSync(join(tmpdir(),'saydo-business-http-')),owner='public-saydo-owner-fixture-token',source='public-saydo-source-fixture-token';let gateway:Gateway|null=null;
 const config:GatewayConfig={host:'127.0.0.1',port:0,databasePath:join(root,'live.sqlite'),eventLogPath:join(root,'events.jsonl'),providerInventoryPath:join(root,'devices.yaml'),sourceToken:source,ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null};
 try{writePrivateFileExclusive(config.providerInventoryPath,readFileSync(join(process.cwd(),'devices.yaml')));gateway=new Gateway(config,{transport});const {url}=await gateway.start(),call=(path:string,body?:object,token=owner)=>fetch(url+'/v3/owner/personal/'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Octoooo-Protocol-Version':'1.1.0','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const query='saydo-business?spaceId=unified&caseId='+randomUUID();expect((await call(query,undefined,source)).status).toBe(401);const initialized=await call('vault',{action:'initialize',passphrase:'public SayDo HTTP initialized fixture'});expect(initialized.status).toBe(200);
  const response=await call(query);expect(response.status).toBe(process.platform==='win32'?200:503);if(process.platform==='win32'){const payload=await response.json();expect(payload).toEqual({jobs:[]});expect(validOwnerHttpContract('personal-saydo-business',payload)).toBe(true);}else expect(JSON.stringify(await response.json())).not.toContain('jobs');
 }finally{await gateway?.stop();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);
