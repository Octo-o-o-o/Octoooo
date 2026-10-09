import Database from 'better-sqlite3';
import {PersonalMcpOAuthHttp} from '../../apps/gateway/src/gateway/personal-mcp-oauth-http.js';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {PersonalVault} from '../../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalMcpIdentity} from '../../apps/gateway/src/adapters/sqlite/personal-mcp-identity.js';
import {PersonalMcpConsumer} from '../../apps/gateway/src/adapters/sqlite/personal-mcp-consumer.js';
import {PersonalDataAccess} from '../../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../../apps/gateway/src/adapters/sqlite/personal-data-principals.js';
import {PersonalDispatch} from '../../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalMcpHttpRuntime} from '../../apps/gateway/src/gateway/personal-mcp-http.js';
import type {DataGrantInput} from '../../apps/gateway/src/adapters/sqlite/data-access-types.js';

export async function fixture(){
 const db=new Database(':memory:');let now=1_900_000_000_000;const vault=new PersonalVault(db,()=>now);await vault.initialize('public-mcp-consumer-fixture');

 const server=createServer((req,res)=>{void (async()=>{if(!await oauth?.handle(req,res)&&(!http||!await http.handle(req,res))){res.statusCode=404;res.end();}})().catch(()=>{res.statusCode=500;res.end();});});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address() as {port:number};const origin=`http://127.0.0.1:${address.port}`;
 const config={issuer:origin+'/',resource:origin+'/v3/mcp',ownerApplication:origin+'/owner/',allowLoopbackDevelopment:true,allowedOrigins:[origin]};
 const identity=new PersonalMcpIdentity(db,vault,config,()=> 'public-owner-digest');const oauth=new PersonalMcpOAuthHttp(identity);
 const boundary=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 const authorize=()=>{const installation=identity.register({label:'Synthetic public MCP consumer',providerId:'unverified-consumer',redirectUris:['http://127.0.0.1:49152/callback'],clientType:'public'},boundary()),verifier=randomBytes(32).toString('base64url');const pending=identity.authorize({client_id:installation.installation.clientId,response_type:'code',redirect_uri:installation.installation.redirectUris[0]!,resource:config.resource,scope:'data:read',state:'public-software-client-state',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});const code=new URL(identity.decide(pending.requestId,1,true,boundary()).redirect).searchParams.get('code')!;const token=identity.exchange({clientId:installation.installation.clientId,code,redirectUri:installation.installation.redirectUris[0]!,resource:config.resource,verifier});const auth=identity.authenticateBearer('Bearer '+token.access_token,config.resource,'data:read');return {installation,token,auth};};
 const first=authorize(),data=new PersonalDataAccess(db,vault,new LocalDataPrincipals(vault,identity)),dispatch=new PersonalDispatch(db,vault,()=>now);dispatch.attachDataAccess(data);const consumer=new PersonalMcpConsumer(db,identity,data,dispatch);const http=new PersonalMcpHttpRuntime(identity,consumer,config);
 const c=new PersonalCases(db,vault).create({clientId:randomUUID(),spaceId:'unified',rawStatement:'public MCP delivery',expectations:[],hardConstraints:[]},'owner',boundary());
 const candidate=vault.saveRecord({spaceId:'unified',caseId:c.id,kind:'fact',semanticKey:'public-label',text:'PRIVATE-UNGRANTED-CONTENT',purposes:['delivery'],validUntil:null,source:{namespace:'mcp-test',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[]}}),record=vault.confirmRecord('unified',candidate.id,1);
 const input=(kind:DataGrantInput['kind']):DataGrantInput=>({clientId:randomUUID(),kind,spaceId:'unified',caseId:c.id,principalId:kind==='processor_read'?'anyvia.local.compiler':first.auth.snapshot.principal.id,processingPurpose:'delivery',recordRevisions:{[record.id]:record.revision},fields:['semanticKey'],expiresAt:now+60000,maxUses:1,maxBytes:65536});
 const processor=data.create(input('processor_read'),boundary()),disclosure=data.create(input('recipient_disclosure'),boundary());
 const context=data.compile({clientId:randomUUID(),spaceId:'unified',caseId:c.id,processorGrantId:processor.id,disclosureGrantId:disclosure.id,recipientId:first.auth.snapshot.principal.id,processingPurpose:'delivery',recordRevisions:{[record.id]:record.revision},fields:['semanticKey'],expiresAt:now+50000,maxBytes:65536},boundary());
 const args={spaceId:'unified',contextId:context.id};
 const enqueue=()=>data.enqueue(dispatch,'unified',context.id,boundary());
 const meta={'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientInfo':{name:'public-software-client',version:'1'},'io.modelcontextprotocol/clientCapabilities':{}};
 const call=(method:string,params:Record<string,unknown>,extra:Record<string,string>={})=>fetch(config.resource,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+first.token.access_token,'MCP-Protocol-Version':'2026-07-28','Mcp-Method':method,...extra},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{...params,_meta:meta}})});
 return {db,vault,identity,first,authorize,data,dispatch,consumer,c,record,context,args,disclosure,boundary,enqueue,call,origin,config,advance:(ms:number)=>{now+=ms;},close:async()=>{http!.dispose();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));identity.dispose();vault.dispose();db.close();}};
}