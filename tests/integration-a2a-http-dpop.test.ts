import {it,expect} from 'vitest';
import {createServer,request as httpRequest} from 'node:http';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import type {PersonalA2ACredentialView} from '@anyvia/contracts/personal-execution';
import type {IntegrationA2A} from '../apps/gateway/src/modules/personal/application/integration-a2a.js';
import type {IntegrationA2APrincipal} from '../apps/gateway/src/modules/personal/ports/integration-a2a.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationA2AProofs} from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a-proof.js';
import {PersonalA2AHttp} from '../apps/gateway/src/gateway/personal-a2a-http.js';
import {PersonalA2AHttpAuthority} from '../apps/gateway/src/gateway/personal-a2a-authority.js';
import {a2aDpopJkt,verifyA2ADpop,A2ADpopNonceRequired} from '../apps/gateway/src/adapters/host-transport/integration-a2a-dpop.js';

// Actual HTTP, signature verification and encrypted Original nonce journal.
// Credential issue/current Native/Owner permission are explicit fixture ports.
// No task/result body, Native receiver approval or joint acceptance is exercised.
it('HTTP advertises DPoP, commits a nonce challenge, accepts a fresh signed retry and rejects replay or duplicate proof headers',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC A2A HTTP DPoP fixture');
 const server=createServer((req,res)=>{void runtime.handle(req,res);});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/v3/a2a`,card=new URL('/.well-known/agent-card.json',endpoint).href;
 const keys=generateKeyPairSync('ec',{namedCurve:'P-256'}),publicKey=keys.publicKey.export({format:'jwk'}),jkt=a2aDpopJkt(publicKey),token='PUBLIC-fixture-not-an-issued-credential';
 const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),base=vectors.requests.find((r:{operation:string})=>r.operation==='task.create');
 const now=Date.now(),status=vault.status();let calls=0,revoked=false;
 const c:PersonalA2ACredentialView={id:'PUBLIC-credential-0001',revision:1,policyRevision:'1',clientId:'PUBLIC-client',credentialEpoch:'PUBLIC-credential-epoch',connectionEpoch:'1',jkt,name:'PUBLIC',connectionId:'PUBLIC-connection',endpoint,workspace:base.payload.target,operations:['task.get'],budget:base.payload.budget,commandTtlMs:30000,expiresAt:now+60000,state:'active'};
 const p:IntegrationA2APrincipal={actor:{scope:{tenant:'PUBLIC-tenant',actor:'PUBLIC-owner',device:'PUBLIC-device',requestId:'PUBLIC-request',observedAt:now,service:false},strongAuthAt:now,ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}},client:{clientId:c.clientId,credentialId:c.id,credentialRevision:c.revision,credentialEpoch:c.credentialEpoch,connectionEpoch:c.connectionEpoch,resource:endpoint,jkt},connectionId:c.connectionId,workspace:c.workspace,manifest:vectors.capabilities,operations:c.operations};
 const credentialPort={endpoint,assertCurrent:()=>{if(revoked)throw new HostError('AUTH_REVOKED');return c;},authenticate:async(authorization:string,_requestId:string,proof:string,method:string,resource:string)=>{
  calls++;if(authorization!=='DPoP '+token)throw new HostError('AUTH_REVOKED');
  const claims=verifyA2ADpop({proof,token,jkt,method,resource,now});
  const fence=vault.withObservedTime(()=>db.transaction(()=>new PersonalIntegrationA2AProofs(db,vault).consume(p.actor,{id:c.id,revision:c.revision,jkt,expiresAt:c.expiresAt},claims,now)).immediate(),()=>now);
  if(fence.kind==='nonce')throw new A2ADpopNonceRequired(fence.nonce);return p;
 }};
 const authority=new PersonalA2AHttpAuthority(credentialPort,{assertCurrent:()=>{}}),runtime=new PersonalA2AHttp({} as IntegrationA2A,authority,{endpoint,allowedOrigins:['https://client.example.test']});
 const proof=(nonce?:string)=>{const header=Buffer.from(JSON.stringify({typ:'dpop+jwt',alg:'ES256',jwk:publicKey})).toString('base64url'),body=Buffer.from(JSON.stringify({jti:randomUUID(),htm:'GET',htu:card,iat:Math.floor(now/1000),ath:createHash('sha256').update(token).digest('base64url'),...(nonce?{nonce}:{})})).toString('base64url');return header+'.'+body+'.'+sign('sha256',Buffer.from(header+'.'+body),{key:keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');};
 try{
  const publicCard=await fetch(card).then(r=>r.json());expect(publicCard.securitySchemes.scoped.httpAuthSecurityScheme.scheme).toBe('DPoP');expect(calls).toBe(0);
  const challenge=await fetch(card,{headers:{authorization:'DPoP '+token,dpop:proof(),origin:'https://client.example.test'}});
  expect(challenge.status).toBe(401);expect(challenge.headers.get('www-authenticate')).toBe('DPoP error="use_dpop_nonce", algs="ES256"');expect(challenge.headers.get('cache-control')).toBe('no-store');expect(challenge.headers.get('access-control-expose-headers')).toContain('DPoP-Nonce');
  expect(await challenge.json()).toEqual({error:'use_dpop_nonce'});const nonce=challenge.headers.get('dpop-nonce')!;expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const validProof=proof(nonce),headers={authorization:'DPoP '+token,dpop:validProof,'x-forwarded-host':'attacker.example.test','x-forwarded-proto':'https'};
  const accepted=await fetch(card,{headers});expect(accepted.status).toBe(200);expect((await accepted.json()).skills.map((s:{id:string})=>s.id)).toContain('task.get');
  const replay=await fetch(card,{headers});expect(replay.status).toBe(401);expect(replay.headers.get('www-authenticate')).toContain('DPoP');await replay.text();
  const before=calls;
  const duplicate=await new Promise<number>(resolve=>{const req=httpRequest(card,{headers:{authorization:'DPoP '+token,dpop:[proof(nonce),proof(nonce)]}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode!));});req.end();});
  expect(duplicate).toBe(400);expect(calls).toBe(before);
  const missingToken=await fetch(card,{headers:{dpop:proof(nonce)}});expect(missingToken.status).toBe(401);expect(missingToken.headers.get('www-authenticate')).toBe('DPoP algs="ES256"');await missingToken.text();
  await expect(authority.assertCurrent({...p,client:{...p.client,clientId:'PUBLIC-other-client'}})).rejects.toThrow('AUTH_REVOKED');
  revoked=true;await expect(authority.assertCurrent(p)).rejects.toThrow('AUTH_REVOKED');
 }finally{runtime.dispose();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));vault.dispose();db.close();}
});
