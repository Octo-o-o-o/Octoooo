import {generateKeyPairSync,randomBytes,randomUUID,createHash,sign,verify} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer as ipcServer} from 'node:net';
import {createServer as httpsServer} from 'node:https';
import {TLSSocket} from 'node:tls';
import Database from 'better-sqlite3';
import {canonicalHost} from '@anyvia/contracts/host';
import type {IntegrationCommand,IntegrationReceipt,Host2ExecutionTicket} from '@anyvia/contracts/integration';
import {integrationDigest,integrationBindingDigest,integrationPayloadDigest,integrationKeyFingerprint,signHost2Ticket} from '@anyvia/contracts/integration-digest';
import type {OctoDeskHostConfiguration} from '../../apps/agent-host/src/octodesk-connector.js';
import {IntegrationHostJournal} from '../../apps/agent-host/src/integration-journal.js';
import {writeHostFileExclusive} from '../../apps/agent-host/src/private-file.js';
import {ensurePrivateDirectory} from '../../apps/gateway/src/private-fs.js';
import {PersonalExecutionPki} from '../../apps/gateway/src/gateway/personal-execution-pki.js';

const golden=JSON.parse(readFileSync(new URL('../../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
/** Synthetic original journal, signed Native IPC and real local mutual TLS.
 * There is no provider, real profile, Owner authority or execution endpoint. */
export async function receiptRecoveryFixture(){
  const root=mkdtempSync(join(tmpdir(),'anyvia-receipt-recovery-'));ensurePrivateDirectory(root);
  const issuer=generateKeyPairSync('ed25519'),host=generateKeyPairSync('ed25519'),native=generateKeyPairSync('ed25519'),key=randomBytes(32),now=Date.now();
  const command=structuredClone(golden.requests.find((v:IntegrationCommand)=>v.operation==='task.create')) as IntegrationCommand<'task.create'>;
  command.deadline=now-30000;command.payload.input={text:'PUBLIC strict receipt query fixture',memoryPackets:[],artifactRefs:[]};command.payloadDigest=integrationPayloadDigest(command);
  const effectId='PUBLIC-original-effect',taskId='PUBLIC-original-task',runId='PUBLIC-original-run';
  const endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-receipt-'+randomUUID():join(root,'native.sock');
  const credentialFile=join(root,'credential.json'),instancePublicKeyFile=join(root,'instance.pub');
  const privateFile=(name:string,bytes:string|Buffer)=>{const path=join(root,name);writeHostFileExclusive(path,bytes);return path;};
  privateFile('credential.json',JSON.stringify({format:'anyvia.integration.credential/1',credentialId:'PUBLIC-expired-credential',privateKey:host.privateKey.export({format:'pem',type:'pkcs8'}),expiresAt:now-10000,connectionEpoch:command.connectionEpoch,connectionId:command.connectionId,hostId:command.hostId}));
  privateFile('instance.pub',native.publicKey.export({format:'pem',type:'spki'}));
  const profile:OctoDeskHostConfiguration={provider:'octodesk',instance_id:command.octodeskInstanceId,connector_revision:'PUBLIC',checkout_id:'PUBLIC',runtime_home:root,control_scope:{tenant_id:command.tenantId!},endpoint,credentialFile,instancePublicKeyFile,schemaDigest:command.schemaDigest,fixturesDigest:golden.capabilities.fixturesDigest,binding:{tenantId:command.tenantId!,actorId:command.actorId!,deviceId:command.deviceId!,hostId:command.hostId,connectionId:command.connectionId,instanceId:command.octodeskInstanceId,instanceFingerprint:integrationKeyFingerprint(native.publicKey),connectionEpoch:command.connectionEpoch,authorityEpoch:command.authorityEpoch,workspaceIdentities:{[command.workspaceId!]:command.payload.target.canonicalIdentity}}};
  const receipt:IntegrationReceipt={...golden.receipt,contractVersion:command.contractVersion,schemaDigest:command.schemaDigest,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,operationId:command.operationId,operation:command.operation,payloadDigest:command.payloadDigest,revision:'1',nativeIds:{...golden.receipt.nativeIds,taskId,runId},deliveryState:'accepted',executionState:'running',receivedAt:now,reason:'PUBLIC original accepted, billing pending',result:null,resultDigest:null,operationUsage:{costState:'pending_reconciliation',tokens:null,estimatedCostMicros:null,observedCostMicros:null,billingFinal:false,evidenceDigest:null}};
  const state={reply:receipt as IntegrationReceipt|null,badSignature:false,requests:[] as Array<{method:string;body:unknown}>,posts:[] as Array<{path:string;effectId:string;receipt:IntegrationReceipt}>,durable:true,dropAck:false,stallReply:false,stallAck:false,beforeReply:()=>{},beforeAck:()=>{}};
  const ipc=ipcServer(socket=>{socket.on('error',()=>{});let bytes=Buffer.alloc(0);socket.on('data',chunk=>{bytes=Buffer.concat([bytes,chunk]);const end=bytes.indexOf(10);if(end<0)return;
    const {proof,...request}=JSON.parse(bytes.subarray(0,end).toString('utf8'));
    if(!verify(null,Buffer.from(canonicalHost(request)),host.publicKey,Buffer.from(proof,'base64url'))){socket.destroy();return;}
    state.requests.push({method:request.method,body:request.body});state.beforeReply();
    if(state.stallReply){const timer=setInterval(()=>socket.write(' '),100);socket.once('close',()=>clearInterval(timer));return;}
    const response={protocol:'anyvia.integration.ipc/1',requestId:request.requestId,requestNonce:request.nonce,result:state.reply,error:null};
    socket.end(canonicalHost({...response,proof:(state.badSignature?randomBytes(64):sign(null,Buffer.from(canonicalHost(response)),native.privateKey)).toString('base64url')})+'\n');
  });});
  let https:ReturnType<typeof httpsServer>|undefined;
  const close=async()=>{https?.closeAllConnections();if(https?.listening)await new Promise<void>(resolve=>https!.close(()=>resolve()));if(ipc.listening)await new Promise<void>(resolve=>ipc.close(()=>resolve()));key.fill(0);rmSync(root,{recursive:true,force:true});};
  try{
  await new Promise<void>(resolve=>ipc.listen(endpoint,resolve));if(process.platform!=='win32')chmodSync(endpoint,0o600);
  const pki=await PersonalExecutionPki.open(root,'PUBLIC-receipt-recovery'),client=await pki.issuePublic(command.tenantId!,command.hostId,host.publicKey.export({format:'pem',type:'spki'}).toString());
  https=httpsServer({...pki.tls(),requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.3'},(req,res)=>{let bytes='';req.setEncoding('utf8');req.on('data',chunk=>{bytes+=chunk;});req.once('end',()=>{
    if(!(req.socket instanceof TLSSocket)||!req.socket.authorized||req.url!=='/v1/execution/host/integration/receipt'||req.method!=='POST'){res.writeHead(403);res.end('{}');return;}
    state.posts.push({path:req.url,...JSON.parse(bytes)});state.beforeAck();if(state.dropAck){res.destroy();return;}res.writeHead(200,{'content-type':'application/json'});
    if(state.stallAck){res.write(' ');const timer=setInterval(()=>res.write(' '),100);res.once('close',()=>clearInterval(timer));return;}
    res.end(JSON.stringify({durable:state.durable}));
  });});
  await new Promise<void>(resolve=>https!.listen(0,'127.0.0.1',resolve));
  const config={format:'anyvia.agent-host/1',home:root,authority_epoch:command.authorityEpoch,setup_only:false,integrations:[profile],integration_journal_key:privateFile('integration-journal.key',key.toString('base64')+'\n'),trusted_keys:[{kid:'PUBLIC-issuer',file:privateFile('issuer.pub',issuer.publicKey.export({format:'pem',type:'spki'}))}],transport:{gateway:'https://127.0.0.1:'+(https.address() as {port:number}).port,key:privateFile('enrollment.key',host.privateKey.export({format:'pem',type:'pkcs8'})),cert:privateFile('host-client.pem',client.certificate),ca:privateFile('gateway-ca.pem',pki.tls().ca),hello:{node_id:command.hostId,tenant_id:command.tenantId,boot_id:randomUUID(),telemetry:false}}};
  const configurationFile=privateFile('config.json',JSON.stringify(config)),dbPath=join(root,'journal.sqlite');
  const seed=(id:string,c:IntegrationCommand,firstReceipt?:IntegrationReceipt)=>{
    const db=new Database(dbPath);try{const journal=new IntegrationHostJournal(db,key),ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId:id,origin:{kind:'personal_dispatch',id:'PUBLIC-original-dispatch'},tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,octodeskInstanceId:c.octodeskInstanceId,workspaceId:c.workspaceId,operationId:c.operationId,grantRef:c.grantRef,authorityEpoch:c.authorityEpoch,commandDigest:integrationDigest(c),bindingDigest:integrationBindingDigest(c),issuedAt:now-40000,expiresAt:now-30000};
      journal.receive({effectId:id,command:c,ticket,signedTicket:signHost2Ticket(ticket,'PUBLIC-issuer',issuer.privateKey),bootId:'PUBLIC-old-boot'});journal.handoff(id,'PUBLIC-old-boot');if(firstReceipt)journal.record(id,firstReceipt);
    }finally{db.close();}
  };seed(effectId,command);
  const windowId=randomUUID(),spec={format:'anyvia.owner-test-window/1',mode:'accepted_task_reconciliation_only',ownerStartAuthorized:true,windowId,startAtMs:now-1000,hardStopAtMs:now+2700000-1000,maximumNewTasks:0,modelAttemptsAllowed:0,noFreshExecutionAuthorization:true,recovery:{effectId,connectionId:command.connectionId,operationId:command.operationId,taskId,runId,commandDigest:integrationDigest(command),payloadDigest:command.payloadDigest},hostRecovery:{configurationFile,configurationSha256:sha(readFileSync(configurationFile))}};
  const windowFile=privateFile('owner-window-'+windowId+'.private.json',JSON.stringify(spec)),input={format:'anyvia.host.integration-receipt-recovery/1',windowFile,windowSha256:sha(readFileSync(windowFile)),configurationFile},inputPath=privateFile('input.json',JSON.stringify(input));
  const rewriteSpec=(change:(value:typeof spec)=>void)=>{change(spec);writeFileSync(windowFile,JSON.stringify(spec));input.windowSha256=sha(readFileSync(windowFile));writeFileSync(inputPath,JSON.stringify(input));};
  return{root,command,effectId,taskId,runId,state,receipt,profile,config,configurationFile,dbPath,key,spec,windowFile,inputPath,input,seed,rewriteSpec,privateFile,
    read:()=>{const db=new Database(dbPath,{readonly:true});try{return{entry:db.prepare('SELECT phase,receipt FROM integration_inbox WHERE effect_id=?').get(effectId),acks:db.prepare('SELECT effect_id,acknowledged FROM integration_receipts ORDER BY position').all()};}finally{db.close();}},
    close};
  }catch(error){await close();throw error;}
}
