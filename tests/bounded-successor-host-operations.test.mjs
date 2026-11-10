import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID,randomBytes,generateKeyPairSync} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import https from 'node:https';
import {setImmediate} from 'node:timers';
import {WebSocket,WebSocketServer} from 'ws';
import Database from 'better-sqlite3';
import {IntegrationHostJournal} from '../apps/agent-host/dist/integration-journal.js';
import {IntegrationHostSupervisor} from '../apps/agent-host/dist/integration-supervisor.js';
import {IntegrationHostTransport} from '../apps/agent-host/dist/integration-transport.js';
import {integrationDigest,integrationPayloadDigest,integrationBindingDigest,signHost2Ticket} from '../protocol/generated/node/integration-digest.js';
import {hostFrames,HostFrameAssembler} from '../protocol/generated/node/host-frames.js';
import {SuccessorHostParticipant,scopedSuccessorSupervisor,successorTransportClass,startSuccessorPresence,
  assertCredentialObservation,waitForCredentialObservation,runSuccessorRenewal,nativeCredentialApprovalDigest} from '../scripts/bounded-successor-host-operations.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const write=(f,v)=>fs.writeFileSync(f,typeof v==='string'?v:JSON.stringify(v),{mode:0o600,flag:'wx'});
function windowFixture(){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'anyvia-PUBLIC-host-')));
  let time=1000000,mono=0;
  const spec={format:'anyvia.owner-test-window/1',windowId:randomUUID(),ownerStartAuthorized:true,startAtMs:time,hardStopAtMs:time+2700000,
    successorCandidateFiles:{runtimeManifest:path.join(dir,'PUBLIC-runtime.json')},
    boundedTestAuthorization:{successor:{operationId:randomUUID(),original:{operationId:randomUUID()}}}};
  const file=path.join(dir,'PUBLIC-window.json');write(file,spec);const sha=hash(fs.readFileSync(file)),base=path.join(dir,'.anyvia-owner-window-'+spec.windowId);
  write(base+'.admitted.json',{format:'anyvia.owner-test-window-admission/1',windowId:spec.windowId,windowSha256:sha});
  return{dir,spec,file,sha,base,make:()=>new SuccessorHostParticipant(file,sha,{now:()=>time,monotonic:()=>mono}),
    advance:n=>{time+=n;mono+=n;},regress:()=>{time--;},cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
test('participant observes Root admission without rewriting it and cannot reopen its own slot',()=>{
  const f=windowFixture();try{const old=fs.readFileSync(f.base+'.admitted.json');const g=f.make();g.assertCurrent();
    assert.deepEqual(fs.readFileSync(f.base+'.admitted.json'),old);assert.throws(()=>f.make(),/EEXIST/);
    g.close();assert.throws(()=>g.assertCurrent(),/stopped/);assert.throws(()=>f.make());
  }finally{f.cleanup();}
});
for(const kind of ['missing-root','late','changed-window','replaced-admission','regressed-clock','normal-stop'])test('participant rejects '+kind,()=>{
  const f=windowFixture();try{
    if(kind==='missing-root'){fs.unlinkSync(f.base+'.admitted.json');assert.throws(()=>f.make());return;}
    if(kind==='late'){f.advance(120001);assert.throws(()=>f.make(),/late/);return;}
    const g=f.make();
    if(kind==='changed-window')fs.appendFileSync(f.file,' ');
    if(kind==='replaced-admission'){const b=fs.readFileSync(f.base+'.admitted.json');fs.renameSync(f.base+'.admitted.json',f.base+'.old');write(f.base+'.admitted.json',b.toString());}
    if(kind==='regressed-clock')f.regress();
    if(kind==='normal-stop')f.advance(2400000);
    assert.throws(()=>g.assertCurrent());assert.equal(fs.existsSync(f.base+'.stopped.json'),true);
  }finally{f.cleanup();}
});
const expected={windowId:randomUUID(),windowSha256:'a'.repeat(64),processNonce:randomUUID(),pid:12345,createdAt:'PUBLIC-creation',
  nativeRuntimeDigest:'sha256:'+'b'.repeat(64),connectionId:'PUBLIC-connection',approvalDigest:'c'.repeat(64),
  fingerprint:'sha256:'+'d'.repeat(64),phase:2,challenge:randomUUID()};
const observation=()=>({format:'anyvia.native-successor-credential-observation/1',...expected,state:'ready',legacyQueryAuthorizesExecution:false});

test('only the observation boundary adapts a product digest to the actual Native IPC bare hex',()=>{
  const digest='c'.repeat(64);assert.equal(nativeCredentialApprovalDigest('sha256:'+digest),digest);assert.equal(nativeCredentialApprovalDigest(digest),digest);
  for(const value of ['',null,{},'sha256:old','SHA256:'+digest,'sha256:sha256:'+digest])assert.throws(()=>nativeCredentialApprovalDigest(value));
  assert.throws(()=>assertCredentialObservation({...observation(),approvalDigest:'sha256:'+digest},expected));
});
test('credential observation binds phase, current approval, process and one challenge',()=>{
  assertCredentialObservation(observation(),expected);
  for(const change of [{phase:1},{approvalDigest:'old'},{processNonce:'old'},{pid:12346},{challenge:'old'},
    {state:'repair_required'},{legacyQueryAuthorizesExecution:true},{extra:true}])assert.throws(()=>assertCredentialObservation({...observation(),...change},expected));
});
test('credential waiting stops before accepting a late observation',async()=>{
  let stopped=false,checks=0;const guard={assertCurrent:()=>{checks++;if(stopped)throw Error('stopped');}};
  await assert.rejects(waitForCredentialObservation({guard,expected,stem:'fixture',exchange:{readPublic:()=>null},pause:async()=>{stopped=true;}}),/stopped/);
  assert.equal(checks,2);
});
function supervisorFixture(){
  const vectors=JSON.parse(fs.readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url)));
  const db=new Database(':memory:'),journal=new IntegrationHostJournal(db,randomBytes(32)),signer=generateKeyPairSync('ed25519');
  const command=globalThis.structuredClone(vectors.requests.find(c=>c.operation==='task.create'));command.operationId=randomUUID();command.deadline=Date.now()+60000;command.payloadDigest=integrationPayloadDigest(command);
  const old={...command,operationId:randomUUID()},effect=c=>'integration:'+integrationDigest([c.tenantId,c.actorId,c.connectionId,c.operationId]).slice(7);
  const ticket=c=>({format:'anyvia.host.ticket/2',effectId:effect(c),origin:{kind:'personal_dispatch',id:'PUBLIC-dispatch'},
    ...Object.fromEntries(['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','workspaceId','operationId','grantRef','authorityEpoch'].map(k=>[k,c[k]])),
    commandDigest:integrationDigest(c),bindingDigest:integrationBindingDigest(c),issuedAt:Date.now(),expiresAt:Date.now()+10000});
  const receipt=c=>({...vectors.receipt,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest});
  const counts={writes:0,queries:0};let stopped=false;
  const connector={id:command.octodeskInstanceId,binding:{connectionId:command.connectionId},
    prepare:async c=>({writeNow:async check=>{check();counts.writes++;return receipt(c);},discard:()=>{}}),
    queryOperation:async c=>{counts.queries++;return receipt(c);}};
  const guard={spec:{boundedTestAuthorization:{bindings:{...command,nativeInstanceId:command.octodeskInstanceId},successor:{operationId:command.operationId,original:{effectId:effect(old)}}}},
    assertCurrent:()=>{if(stopped)throw Error('PUBLIC-stop');}};
  const supervisor=new IntegrationHostSupervisor(journal,{tenantId:command.tenantId,hostId:command.hostId,bootId:'PUBLIC-boot',now:Date.now,
    trustedKeys:new Map([['PUBLIC',signer.publicKey]]),revoked:()=>{guard.assertCurrent();return false;},connector:()=>connector});
  const oldTicket=ticket(old);journal.receive({effectId:effect(old),command:old,ticket:oldTicket,signedTicket:signHost2Ticket(oldTicket,'PUBLIC',signer.privateKey),bootId:'OLD'});
  journal.handoff(effect(old),'OLD');journal.record(effect(old),receipt(old));
  const snapshot=()=>JSON.stringify({inbox:db.prepare('SELECT * FROM integration_inbox WHERE effect_id=?').all(effect(old)),receipts:db.prepare('SELECT * FROM integration_receipts WHERE effect_id=?').all(effect(old)),queries:db.prepare('SELECT * FROM integration_queries WHERE effect_id=?').all(effect(old))});
  return{db,journal,supervisor,guard,command,old,counts,snapshot,effect,signed:c=>signHost2Ticket(ticket(c),'PUBLIC',signer.privateKey),stop:()=>{stopped=true;}};
}
test('real supervisor receives only the new effect; retained pending bytes and ACKs remain intact',async()=>{
  const f=supervisorFixture();try{
    const before=f.snapshot(),s=scopedSuccessorSupervisor(f.supervisor,f.guard,integrationDigest).facade;
    assert.equal(await s.execute(f.effect(f.old),f.signed(f.old),f.old),null);await s.reconcileHandle(f.effect(f.old),f.old);
    assert.deepEqual(s.journal.pending(),[]);assert.throws(()=>s.journal.acknowledge(f.journal.pending()[0].position));
    await s.execute(f.effect(f.command),f.signed(f.command),f.command);assert.equal(f.counts.writes,1);
    await s.execute(f.effect(f.command),f.signed(f.command),f.command);assert.equal(f.counts.writes,1);assert.equal(f.counts.queries,1);
    for(const row of s.journal.pending())s.journal.acknowledge(row.position);
    assert.equal(f.snapshot(),before);assert.equal(f.journal.pending(f.effect(f.old)).length,1);
  }finally{f.db.close();}
});
test('scope rejects mismatched bindings and retains production signed-ticket verification',async()=>{
  const f=supervisorFixture();try{const s=scopedSuccessorSupervisor(f.supervisor,f.guard,integrationDigest).facade;
    for(const key of ['hostId','deviceId','actorId','workspaceId','connectionId','connectionEpoch','octodeskInstanceId'])
      assert.equal(await s.execute(f.effect(f.command),'wrong',{...f.command,[key]:'wrong'}),null);
    await assert.rejects(s.execute(f.effect(f.command),'wrong',f.command));assert.equal(f.counts.writes,0);
    await s.execute(f.effect(f.command),f.signed(f.command),f.command);assert.equal(f.counts.writes,0);
  }finally{f.db.close();}
});
test('scope stop rejects new execute, query, flush and ACK',async()=>{
  const f=supervisorFixture();try{const s=scopedSuccessorSupervisor(f.supervisor,f.guard,integrationDigest).facade;f.stop();
    await assert.rejects(s.execute(f.effect(f.command),f.signed(f.command),f.command),/stop/);
    await assert.rejects(s.reconcileHandle(f.effect(f.command),f.command),/stop/);
    assert.throws(()=>s.journal.pending(),/stop/);assert.throws(()=>s.journal.acknowledge(1),/stop/);assert.equal(f.counts.writes,0);
  }finally{f.db.close();}
});
function tlsFixture(){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'anyvia-PUBLIC-tls-'))),key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=PUBLIC-localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
  return{dir,key:fs.readFileSync(key),cert:fs.readFileSync(cert),cleanup:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
test('real TLS transport scopes pending receipts, queries and offers without touching retained rows',async()=>{
  const f=supervisorFixture(),tls=tlsFixture(),before=f.snapshot(),posted=[];let offer=f.old;
  const server=https.createServer({key:tls.key,cert:tls.cert},(req,res)=>{
    const parts=[];req.on('data',b=>parts.push(b));req.on('end',()=>{
      const body=parts.length?JSON.parse(Buffer.concat(parts)):null;let answer=[];
      if(req.url.endsWith('/queries'))answer=[f.old,f.command].map(c=>({effectId:f.effect(c),handle:c}));
      if(req.url.endsWith('/hello'))answer={protocol:body.protocol,encoding:body.encoding,connectionEpoch:body.connectionEpoch,streamId:body.stream.id,bootId:body.body.bootId,contractVersion:body.body.contractVersion};
      if(req.url.endsWith('/offers'))answer=[{effectId:f.effect(offer),command:offer,signedTicket:f.signed(offer)}];
      if(req.url.endsWith('/receipt')){posted.push(body.effectId);answer={durable:true};}
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(answer));
    });
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const C=successorTransportClass(IntegrationHostTransport),transport=new C({gateway:`https://127.0.0.1:${server.address().port}`,key:tls.key,cert:tls.cert,ca:tls.cert,proxy:null,
    hello:{tenant_id:f.command.tenantId,node_id:f.command.hostId,boot_id:'PUBLIC-boot',manifest_digest:integrationDigest('PUBLIC')},allow_poll_fallback:false},f.supervisor,()=> '1',f.command.schemaDigest,f.guard,integrationDigest);
  try{await transport.cycle();assert.equal(f.counts.writes,0);assert.equal(f.snapshot(),before);offer=f.command;await transport.cycle();
    assert.equal(f.counts.writes,1);assert(posted.every(e=>e===f.effect(f.command)));assert.equal(f.snapshot(),before);
  }finally{await transport.stop();await new Promise(r=>server.close(r));f.db.close();tls.cleanup();}
});
test('actual WebSocket presence sends hello/heartbeat only and rejects a legacy execution frame',async()=>{
  const tls=tlsFixture(),server=https.createServer({key:tls.key,cert:tls.cert}),wss=new WebSocketServer({server}),messages=[];
  let peer,failure;
  wss.on('connection',socket=>{peer=socket;const assembler=new HostFrameAssembler();socket.on('message',bytes=>{const v=assembler.accept(bytes,Date.now());if(v===null)return;messages.push(v);
    if(v.protocol==='anyvia.host/1')socket.send(JSON.stringify({kind:'welcome',connection_epoch:'1',server_time:Date.now()}));});});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let presence;try{presence=await startSuccessorPresence({config:{gateway:`https://127.0.0.1:${server.address().port}`,key:tls.key,cert:tls.cert,ca:tls.cert,proxy:null,
    hello:{protocol:'anyvia.host/1',tenant_id:'PUBLIC',node_id:'PUBLIC'}},guard:{assertCurrent:()=>{}},WebSocket,hostFrames,HostFrameAssembler,onFailure:e=>{failure=e;}});
    assert.equal(presence.epoch(),'1');peer.send(JSON.stringify({kind:'execute',protocol:'anyvia.host/1'}));
    await new Promise(r=>setTimeout(r,60));assert.match(failure.message,/Unexpected/);assert(messages.every(v=>v.protocol==='anyvia.host/1'||v.kind==='heartbeat'));
  }finally{await presence?.stop();await new Promise(r=>wss.close(r));await new Promise(r=>server.close(r));tls.cleanup();}
});

test('renewal cannot release Host before second normal credential preparation',async()=>{
  const b={connectionId:'C',connectionEpoch:'2',hostId:'H',hostFingerprint:'HF',nativeFingerprint:'NF'},old={inviteId:'OLD',...b,instanceFingerprint:'NF'};
  const invite={inviteId:'NEW',...b,maxGrantExpiresAt:2700000,grantRef:'G'},approval={connectionId:'C',grantExpiresAt:2700000,grantRef:'G'};
  const files=new Map([['predecessor-invite',old],['owner-renewal-public',{}],['native-public-health',{}],['native-approval',approval],
    ['owner-probe-ready',{setupId:'NEW',connectionId:'C'}],['owner-state-renewal-active',{details:{setupId:'NEW'}}]]);
  const guard={spec:{windowId:'PUBLIC',hardStopAtMs:2700000,boundedTestAuthorization:{bindings:b,previousApprovalDigest:'old-digest',predecessorInvite:{inviteId:'OLD',inviteDigest:integrationDigest(old)}}},
    assertCurrent:()=>{},readPinned:f=>Buffer.from(JSON.stringify(f==='invite'?invite:{format:'PUBLIC-config'})),workStopAtMs:2400000,now:()=>0};
  let release,host=0;const phases=[];
  const work=runSuccessorRenewal({guard,exchange:{readPublic:s=>files.get(s)??null,writePublic:(s,v)=>files.set(s,v)},home:'PUBLIC',nativeDirectory:'PUBLIC',
    credentialReady:async(phase,digest)=>{phases.push([phase,digest]);if(phase===2)await new Promise(r=>{release=r;});},runHost:async(_config,ready)=>{host++;ready('PUBLIC-boot');},
    ports:{integrationDigest,prepareHostIntegrationInvitation:()=>({invite,invitePath:'invite',hostFingerprint:'HF',nativeFingerprint:'NF'}),discoverOctodeskIntegrationEndpoint:()=>({endpoint:'PUBLIC'}),
      acceptHostIntegrationApproval:()=>({invite,approval}),configureHostIntegrationProfile:()=>({config:{},configPath:'config'}),probeIntegrationHost:async()=>({manifestDigest:'PUBLIC'})}});
  await new Promise(r=>setImmediate(r));assert.equal(host,0);assert.equal(files.has('host-run-ready'),false);assert.deepEqual(phases,[[1,'sha256:old-digest'],[2,integrationDigest(approval)]]);
  release();await work;assert.equal(host,1);assert.equal(files.get('host-run-ready').inviteId,'NEW');
});

