import {randomUUID} from 'node:crypto';
import {rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {expect,it} from 'vitest';
import {mkdtempSync} from '../../apps/gateway/src/windows-private-fs.js';
import {Gateway} from '../../apps/gateway/src/gateway.js';
import {defaultAttentionRule} from '../../apps/gateway/src/modules/personal/domain/attention-policy.js';
const owner='synthetic-attention-owner',source='synthetic-attention-source',phrase='synthetic attention recovery phrase';
for(const [index,transport] of (['node','fastify'] as const).entries())it(`UPGRADE.T09.${110+index} real ${transport} rule and reminder lifecycle preserves source attention and rejects stale writes`,{timeout:30000},async()=>{
 const directory=mkdtempSync(join(tmpdir(),'anyvia-attention-http-'));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error('Unexpected fixture directory');
 const config={host:'127.0.0.1',port:0,databasePath:join(directory,'state.sqlite'),eventLogPath:join(directory,'events.jsonl'),providerInventoryPath:join(process.cwd(),'devices.yaml'),sourceToken:source,ownerToken:owner,allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null};
 let gateway:Gateway|null=null,url='';const call=(path:string,body?:unknown,token=owner)=>fetch(url+'/v3/owner/personal/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,'Octoooo-Protocol-Version':'1.1.0','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{
  gateway=new Gateway(config,{transport});url=(await gateway.start()).url;
  expect((await call('attention-policy?spaceId=unified',undefined,source)).status).toBe(401);expect((await call('attention-policy?spaceId=unified')).status).toBe(423);
  expect((await call('vault',{action:'initialize',passphrase:phrase})).status).toBe(200);const status=await(await call('vault')).json(),expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  const initial=await(await call('attention-policy?spaceId=unified')).json();expect(initial.rule.enabled).toBe(false);
  const saved=await call('attention-policy',{spaceId:'unified',revision:0,rule:{...defaultAttentionRule(),enabled:true},expected});expect(saved.status).toBe(200);
  const c=await(await call('cases',{clientId:randomUUID(),spaceId:'unified',rawStatement:'public reminder test',expectations:[],hardConstraints:[],expected})).json();
  const result=await call('case-obligations',{expected,input:{clientId:randomUUID(),spaceId:'unified',caseId:c.id,caseRevision:c.revision,kind:'question',statement:'question remains pending',sourceText:'Owner reported source',responsible:{kind:'external',label:'Agent'},dueAt:null}});expect(result.status).toBe(200);const o=await result.json();
  let page:{items:Array<{sourceId:string;reason:string;delivery:string}>}|undefined;const deadline=Date.now()+5000;
  while(Date.now()<deadline){const r=await call('attention-inbox?spaceId=unified');expect(r.status).toBe(200);page=await r.json();if(page!.items.length)break;await new Promise(r=>setTimeout(r,25));}
  expect(page!.items).toEqual([expect.objectContaining({sourceId:o.id,reason:'eligible',delivery:'available_in_app'})]);
  expect((await call('case-obligation-actions',{spaceId:'unified',caseId:c.id,id:o.id,revision:o.revision,action:{kind:'read'},expected})).status).toBe(200);
  expect((await(await call('attention-inbox?spaceId=unified')).json()).items[0].reason).toBe('already_read');
  await gateway.stop();gateway=new Gateway(config,{transport});url=(await gateway.start()).url;expect((await call('vault',{action:'unlock',passphrase:phrase})).status).toBe(200);
  expect((await(await call('attention-policy?spaceId=unified')).json()).revision).toBe(1);
  expect((await call('attention-policy',{spaceId:'unified',revision:1,rule:defaultAttentionRule(),expected})).status).toBe(409);
 }finally{await gateway?.stop();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
