import {request as httpRequest} from 'node:http';
import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {mcpIdentityGateway} from './helpers/mcp-identity-gateway.js';
import {productBoundary,publicProductFamily} from './helpers/product-connections-http-helper.js';
import {source,owner} from './helpers/r6-gateway.js';
import type {PersonalVaultStatus,PersonalProductConnectionView} from '@anyvia/contracts/types';
it.each(['node','fastify'] as const)('UPGRADE.T06.139 actual %s Owner product registry is wired to existing OAuth and denies stale or missing authority',async transport=>{
 const f=await mcpIdentityGateway(transport),path='/v3/owner/personal/product-connections';try{
 expect((await f.request(path+'?catalog=1','GET',undefined,source)).status).toBe(401);
 const initialized=await f.request('/v3/owner/personal/vault','POST',{action:'initialize',passphrase:'public-product-gateway-recovery'});expect(initialized.status).toBe(200);const expected=productBoundary(await initialized.json() as PersonalVaultStatus),family=await publicProductFamily(f,expected),input={clientId:randomUUID(),spaceId:'unified',profileId:'chatgpt-dot-plugin',familyId:family.id,label:'Public dot attribution'};
 expect((await f.request(path,'POST',{action:'link',input})).status).toBe(400);
 expect((await f.request(path,'POST',{action:'link',input,expected:{...expected,nodeId:randomUUID()}})).status).toBe(409);
 const saved=await f.request(path,'POST',{action:'link',input,expected});expect(saved.status).toBe(201);const value=await saved.json() as PersonalProductConnectionView;expect(value).toMatchObject({officialProductIdentity:'unverified',localOAuth:{available:true}});
 const listing=await f.request(path+'?spaceId=unified');expect(listing.status).toBe(200);expect(listing.headers.get('cache-control')).toContain('no-store');
 expect((await f.request(path,'POST',{action:'pause',spaceId:'unified',id:value.connection.id,revision:1,expected})).status).toBe(200);
 expect((await f.request(path,'POST',{action:'remove',spaceId:'unified',id:value.connection.id,revision:2,expected})).status).toBe(409);
 const current=productBoundary(await(await f.request('/v3/owner/personal/vault')).json() as PersonalVaultStatus),history=await f.request(path,'POST',{action:'history',spaceId:'unified',id:value.connection.id,expected:current});expect(history.status).toBe(200);expect(await history.json()).toMatchObject({versions:[{historical:true,connection:{state:'paused'}},{historical:true,connection:{state:'linked'}}]});
 }finally{await f.close();}
},30000);

it.each(['node','fastify'] as const)('UPGRADE.T06.141 actual %s slow body preserves original generation across lock/unlock',async transport=>{
 const f=await mcpIdentityGateway(transport);try{const initialized=await f.request('/v3/owner/personal/vault','POST',{action:'initialize',passphrase:'public-slow-product-recovery'}),expected=productBoundary(await initialized.json() as PersonalVaultStatus),family=await publicProductFamily(f,expected),body=JSON.stringify({action:'link',input:{clientId:randomUUID(),spaceId:'unified',profileId:'meta-muse-connector',familyId:family.id,label:'Old generation'},expected});let request:ReturnType<typeof httpRequest>|undefined;
 const response=new Promise<number>((resolve,reject)=>{request=httpRequest(f.url+'/v3/owner/personal/product-connections',{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode!));});request.on('error',reject);request.write(body.slice(0,body.length-1));});void response.catch(()=>{});
 await new Promise(resolve=>setTimeout(resolve,100));expect((await f.request('/v3/owner/personal/vault','POST',{action:'lock'})).status).toBe(200);await new Promise(resolve=>setTimeout(resolve,1100));expect((await f.request('/v3/owner/personal/vault','POST',{action:'unlock',passphrase:'public-slow-product-recovery'})).status).toBe(200);request!.end(body.slice(-1));expect(await response).toBe(409);expect(await(await f.request('/v3/owner/personal/product-connections?spaceId=unified')).json()).toMatchObject({connections:[]});
 }finally{await f.close();}
},30000);
