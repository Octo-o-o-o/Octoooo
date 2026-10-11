import type {OpenCodeOwnedHttp} from '../apps/gateway/src/adapters/opencode-owned-http.js';
import type {Server} from 'node:http';
import {test,expect} from 'vitest';
import {createServer,type RequestOptions} from 'node:https';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import type {PersonalConnection} from '@anyvia/contracts/types';
import {openCodeTestBinary} from './helpers/native-provider-binaries.js';
import {MacOpenCodeScope} from '../apps/gateway/src/adapters/opencode-macos-scope.js';
import {OpenCodeModelRelay} from '../apps/gateway/src/adapters/opencode-model-relay.js';
import type {OpenCodeModelTarget} from '../apps/gateway/src/modules/shared/opencode-model-target.js';
import {publicTlsFixture} from './w13-public-tls-fixture.js';
test.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('UPGRADE.T11.993 official Mac OpenCode native returns TLS fixture text through host-only credential relay and final guard',async()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'anyvia-opencode-model-'))),{cert,key}=publicTlsFixture('localhost');let relayPort=0,requests=0,headers:unknown,body:unknown;const incoming:unknown[]=[];
 const server=createServer({cert,key},(req,res)=>{let raw='';req.on('data',part=>raw+=part);req.on('end',()=>{requests++;headers=req.headers;body=JSON.parse(raw);res.writeHead(200,{'Content-Type':'text/event-stream'});const frames=[['message_start',{type:'message_start',message:{id:'msg_fixture',type:'message',role:'assistant',content:[],model:'claude-haiku-4-5-20251001',stop_reason:null,stop_sequence:null,usage:{input_tokens:10,output_tokens:0}}}],['content_block_start',{type:'content_block_start',index:0,content_block:{type:'text',text:''}}],['content_block_delta',{type:'content_block_delta',index:0,delta:{type:'text_delta',text:'PUBLIC OPENCODE TLS FIXTURE RESPONSE'}}],['content_block_stop',{type:'content_block_stop',index:0}],['message_delta',{type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:8}}],['message_stop',{type:'message_stop'}]];for(const [event,data]of frames)res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);res.end();});});
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const port=(server.address() as AddressInfo).port;
 class FixtureRelay extends OpenCodeModelRelay{override async listenTcp(){relayPort=await super.listenTcp();return relayPort;}protected override async destination():Promise<RequestOptions>{return {hostname:'127.0.0.1',port,servername:'localhost',ca:cert,rejectUnauthorized:true};}}
 class FixtureScope extends MacOpenCodeScope{protected static override createModelRelay(target:OpenCodeModelTarget,credential:()=>string,write:(effect:()=>void)=>void,current:()=>void,signal:AbortSignal){const relay=new FixtureRelay(target,credential,write,current,signal);(relay as unknown as {server:Server}).server.on('request',req=>{let raw='';req.on('data',part=>raw+=part);req.on('end',()=>incoming.push({url:req.url,body:raw}));});return relay;}}
 const credential=join(root,'fixture-credential');writeFileSync(credential,'SYNTHETIC-NOT-A-PROVIDER-ACCOUNT',{mode:0o600});let scope:MacOpenCodeScope|undefined;
 try{scope=await FixtureScope.acquire({root,executable:openCodeTestBinary(),hostId:'fixture',profileId:'model',model:{credentialFile:credential,recipientId:'synthetic-tls-peer',maxOutputTokens:4096,maxCostMicros:1000000}},{id:randomUUID(),revision:1,connectionEpoch:1,hostId:'fixture',profileId:'model',provider:'opencode-server'} as PersonalConnection,new AbortController().signal);expect((await fetch('http://127.0.0.1:'+relayPort+'/v1/messages',{method:'POST',body:'{}'})).status).toBe(403);expect(requests).toBe(0);let writes=0;scope.bindModelDispatch(write=>{writes++;write();});const send=(operation:Parameters<OpenCodeOwnedHttp['prepare']>[0],parameters:Record<string,string>,body:unknown)=>scope!.http.sendAuthorized(scope!.http.prepare(operation,parameters,body),AbortSignal.timeout(10000),write=>write());
 const created=await send('v2.session.create',{},{location:{directory:scope.workspace},model:{providerID:'anthropic',id:'claude-haiku-4-5-20251001',variant:'default'}});expect(created.ok).toBe(true);const sessionID=(created.value as {data:{id:string}}).data.id;
 const messages:unknown[]=[];const streamPromise=scope.http.stream('v2.session.events',{sessionID},AbortSignal.timeout(20000));void streamPromise.catch(()=>{});
 const receive=(async()=>{const stream=await streamPromise;for await(const frame of stream.frames){messages.push(frame);if(JSON.stringify(messages).includes('PUBLIC OPENCODE TLS FIXTURE RESPONSE'))break;}})();void receive.catch(()=>{});
 try{const admitted=await send('v2.session.prompt',{sessionID},{id:'msg_'+randomUUID().replaceAll('-',''),prompt:{text:'Return the public fixture phrase only.'},resume:true});expect(admitted.ok).toBe(true);await receive;}catch(error){throw new Error('Native relay fixture rejected: '+JSON.stringify({incoming,messages}),{cause:error});}finally{try{(await streamPromise).close();}catch{/* Missing stream is reported above. */}}
 expect(requests,JSON.stringify({body,messages,incoming})).toBe(1);expect(headers).toMatchObject({'x-api-key':'SYNTHETIC-NOT-A-PROVIDER-ACCOUNT'});expect(writes).toBeGreaterThan(0);expect(JSON.stringify(messages)).toContain('PUBLIC OPENCODE TLS FIXTURE RESPONSE');expect(scope.binding.policy.networkDisabled).toBe(false);}finally{await scope?.close();await new Promise<void>(done=>server.close(()=>done()));rmSync(root,{recursive:true,force:true});}
},60000);
