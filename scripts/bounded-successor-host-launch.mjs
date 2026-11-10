import fs from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setInterval,clearInterval} from 'node:timers';
import {SuccessorHostParticipant,successorTransportClass,startSuccessorPresence,runSuccessorRenewal,waitForCredentialObservation,nativeCredentialApprovalDigest} from './bounded-successor-host-operations.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ordinary=file=>{const s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||fs.realpathSync(file)!==file)throw Error('Ordinary operation file required');return fs.readFileSync(file);};
const exact=(v,keys)=>{if(!v||Object.keys(v).sort().join(',')!==keys.sort().join(','))throw Error('Operator shape changed');return v;};
const snapshot=(db,effect)=>JSON.stringify(Object.fromEntries(['integration_inbox','integration_receipts','integration_queries'].map(t=>[t,db.prepare(`SELECT * FROM ${t} WHERE effect_id=? ORDER BY rowid`).all(effect)])));

/** Explicit future execution entry. No --start-now shortcut, raw template,
 * environment default, automatic new window, retry, migration or service. */
export async function main(argv=process.argv.slice(2)){
  if(argv.length!==2)throw Error('Explicit immutable window and digest required');
  const guard=new SuccessorHostParticipant(argv[0],argv[1]);
  let event=()=>{},transport,presence,connector,db,key,writer,monitor,log,stopped=false,oldBytes;
  const cleanupErrors=[],operationErrors=[];
  const attempt=action=>{try{return action();}catch(e){cleanupErrors.push(e);}};
  const stop=()=>{
    stopped=true;attempt(()=>guard.close());
    for(const resource of [transport,presence,connector])if(resource)void Promise.resolve().then(()=>resource.stop?resource.stop():resource.close()).catch(e=>cleanupErrors.push(e));
  };
  try{
    const c=exact(guard.spec.hostAutomation,['format','runtimeRoot','hostHome','nativeDirectory','originalConfigPath','originalConfigSha256','nodePath','helperSha256','launcherSha256','supervisorSha256']);
    if(c.format!=='anyvia.successor-host-operations/1'||c.nodePath!==process.execPath||
        ['runtimeRoot','hostHome','nativeDirectory','originalConfigPath','nodePath'].some(k=>!path.isAbsolute(c[k])||path.resolve(c[k])!==c[k]||fs.realpathSync(c[k])!==c[k])||
        sha(ordinary(fileURLToPath(import.meta.url)))!==c.launcherSha256||sha(ordinary(path.join(c.runtimeRoot,'scripts','bounded-successor-host-operations.mjs')))!==c.helperSha256||sha(ordinary(path.join(c.runtimeRoot,'scripts','bounded-successor-gateway-launch.py')))!==c.supervisorSha256||
        fileURLToPath(import.meta.url)!==path.join(c.runtimeRoot,'scripts','bounded-successor-host-launch.mjs')||path.dirname(c.originalConfigPath)!==c.hostHome)throw Error('Frozen Host operator changed');
    guard.readPinned(c.originalConfigPath,c.originalConfigSha256);
    const parent=exact(JSON.parse(guard.readPinned(guard.base+'.host-parent.json')),['format','windowId','windowSha256','pid']);
    if(parent.format!=='anyvia.successor-host-parent/1'||parent.windowId!==guard.spec.windowId||parent.windowSha256!==guard.sha256||parent.pid!==process.ppid)throw Error('Owned foreground Host supervisor required');
    const load=rel=>import(pathToFileURL(path.join(c.runtimeRoot,rel)).href);
    const {createBoundedSuccessorCandidateVerifier}=await load('apps/gateway/dist/adapters/bounded-owner-successor-candidate.js');
    const verify=createBoundedSuccessorCandidateVerifier(guard);
    const check=()=>{guard.assertCurrent();verify(guard.spec.boundedTestAuthorization.successor.candidate);};check();
    const {BoundedOwnerTestExchange}=await load('apps/gateway/dist/adapters/bounded-owner-test-exchange.js');
    const exchange=new BoundedOwnerTestExchange(guard),policy=guard.spec.boundedTestAuthorization;
    log=fs.openSync(path.join(exchange.directory,'successor-host-events.ndjson'),'wx',0o600);
    event=(name,fields={})=>{fs.writeSync(log,JSON.stringify({at:new Date().toISOString(),event:name,windowId:guard.spec.windowId,...fields})+'\n');fs.fsyncSync(log);};
    const files=await load('apps/agent-host/dist/integration-pairing-files.js'),discovery=await load('apps/agent-host/dist/octodesk-endpoint-discovery.js'),
      probe=await load('apps/agent-host/dist/integration-probe.js'),cert=await load('apps/agent-host/dist/host-enrollment.js'),
      digest=await load('protocol/generated/node/integration-digest.js'),frames=await load('protocol/generated/node/host-frames.js');
    const {IntegrationHostJournal}=await load('apps/agent-host/dist/integration-journal.js'),
      {IntegrationHostSupervisor}=await load('apps/agent-host/dist/integration-supervisor.js'),
      {IntegrationHostTransport}=await load('apps/agent-host/dist/integration-transport.js'),
      {OctoDeskIntegrationConnector}=await load('apps/agent-host/dist/octodesk-connector.js'),
      {HostSuccessorRenewalFence}=await load('apps/agent-host/dist/integration-successor-renewal.js'),
      {assertIntegrationJournalReady}=await load('apps/agent-host/dist/integration-journal-migration.js'),
      {readHostFile}=await load('apps/agent-host/dist/private-file.js');
    const require=createRequire(path.join(c.runtimeRoot,'package.json')),Database=require('better-sqlite3'),{WebSocket}=require('ws');check();
    const setup=JSON.parse(guard.readPinned(c.originalConfigPath)),certificate=cert.currentHostSetupCertificate(setup);
    if(certificate.pending||certificate.validFrom>Date.now()||certificate.expiresAt<guard.spec.hardStopAtMs)throw Error('Same Host certificate does not cover complete window');
    cert.resolveHostTransportCertificate(setup);
    const receive=async stem=>{for(;;){check();const v=exchange.readPublic(stem);if(v!==null)return v;await sleep(250);}};
    // Only the Native process-owning operator may produce this observation.
    // Its independently checked IPC status remains the actual readiness fact.
    const native=exact(await receive('native-process-ready'),['format','windowId','windowSha256','processNonce','pid','createdAt','nativeRuntimeDigest']);
    if(native.format!=='anyvia.native-successor-process-observation/1'||native.windowId!==guard.spec.windowId||native.windowSha256!==guard.sha256||
        native.nativeRuntimeDigest!==policy.successor.candidate.nativeRuntimeDigest||!Number.isSafeInteger(native.pid)||native.pid<1||
        typeof native.createdAt!=='string'||!native.createdAt||typeof native.processNonce!=='string'||!native.processNonce)throw Error('Native process observation changed');
    const credentialReady=async(phase,approvalDigest)=>{
      const expected={windowId:guard.spec.windowId,windowSha256:guard.sha256,processNonce:native.processNonce,pid:native.pid,createdAt:native.createdAt,
        nativeRuntimeDigest:native.nativeRuntimeDigest,connectionId:policy.bindings.connectionId,approvalDigest:nativeCredentialApprovalDigest(approvalDigest),fingerprint:policy.bindings.nativeFingerprint,phase,challenge:randomUUID()};
      exchange.writePublic('native-credential-request-'+phase,{format:'anyvia.native-successor-credential-request/1',...expected});
      await waitForCredentialObservation({exchange,guard:{assertCurrent:check},expected,stem:'native-credential-ready-'+phase});
      event('normal_credential_preparation_observed',{phase,processNonce:native.processNonce,approvalDigest});
    };
    for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,stop);
    // One monitor owns shutdown. No reconnect/restart can regain this admission.
    monitor=setInterval(()=>{try{guard.assertCurrent();}catch{stop();}},250);
    const runHost=async(configPath,ready)=>{
      check();const config=JSON.parse(guard.readPinned(configPath)),b=policy.bindings;
      if(config.home!==c.hostHome||config.setup_only!==false||config.instances.length||config.workspaces?.length||config.model_brokers?.length||config.integrations?.length!==1||
          config.transport.hello.node_id!==b.hostId||config.transport.hello.tenant_id!==b.tenantId||config.transport.proxy)throw Error('Exact integration-only Host required');
      const profile=config.integrations[0],binding=profile.binding;
      if(profile.instance_id!==b.nativeInstanceId||binding.connectionId!==b.connectionId||binding.connectionEpoch!==b.connectionEpoch||binding.instanceFingerprint!==b.nativeFingerprint||
          binding.actorId!==b.actorId||binding.deviceId!==b.deviceId||binding.hostId!==b.hostId||binding.tenantId!==b.tenantId)throw Error('Host binding changed');
      const file=path.join(c.hostHome,'writer.lock'),fd=fs.openSync(file,'wx',0o600);writer={file,fd,stat:fs.fstatSync(fd)};
      fs.writeFileSync(fd,JSON.stringify({pid:process.pid,purpose:'one_successor_operation',windowId:guard.spec.windowId})+'\n');fs.fsyncSync(fd);
      db=new Database(path.join(c.hostHome,'journal.sqlite'),{fileMustExist:true});
      // Management must prepare this journal beforehand; execution never
      // upgrades an unknown Host schema as a side effect of constructor use.
      assertIntegrationJournalReady(db);
      oldBytes=snapshot(db,policy.successor.original.effectId);
      if(db.prepare('SELECT count(*) n FROM integration_inbox WHERE effect_id=?').get(policy.successor.original.effectId).n!==1)throw Error('Retained Host effect missing');
      key=Buffer.from(readHostFile(config.integration_journal_key).toString('utf8').trim(),'base64');
      const journal=new IntegrationHostJournal(db,key,{existingOnly:true}),bootId=randomUUID();
      const effectId='integration:'+digest.integrationDigest([b.tenantId,b.actorId,b.connectionId,policy.successor.operationId]).slice(7);
      if(journal.get(effectId))throw Error('Successor effect already exists; no resume');
      connector=new OctoDeskIntegrationConnector(profile,Date.now,check);
      const supervisor=new IntegrationHostSupervisor(journal,{tenantId:b.tenantId,hostId:b.hostId,bootId,now:Date.now,
        trustedKeys:new Map(config.trusted_keys.map(k=>[k.kid,createPublicKey(readHostFile(k.file,false))])),
        revoked:command=>{check();return command.authorityEpoch!==config.authority_epoch;},connector:(id,connection)=>{
          check();if(id!==b.nativeInstanceId||connection!==b.connectionId)throw Error('Connector target changed');return connector;
        }});
      const transportConfig={...config.transport,hello:{...config.transport.hello,boot_id:bootId,telemetry:false},allow_poll_fallback:false,
        key:readHostFile(config.transport.key).toString('utf8'),cert:readHostFile(cert.resolveHostTransportCertificate(config),false),ca:readHostFile(config.transport.ca,false)};
      presence=await startSuccessorPresence({config:transportConfig,guard:{assertCurrent:check},WebSocket,...frames,onFailure:()=>stop()});
      const ScopedTransport=successorTransportClass(IntegrationHostTransport);
      transport=new ScopedTransport(transportConfig,supervisor,presence.epoch,profile.schemaDigest,{spec:guard.spec,assertCurrent:check},digest.integrationDigest);
      // No task exists yet. This first cycle establishes Host2 negotiation;
      // its facade cannot publish/query any retained operation.
      await transport.cycle();check();ready(bootId);event('restricted_host_ready',{bootId,effectId});
      while(!stopped){check();await transport.cycle();if(snapshot(db,policy.successor.original.effectId)!==oldBytes)throw Error('Retained Host evidence changed');await sleep(250);}
    };
    const renewalFence=HostSuccessorRenewalFence.create(c.hostHome,guard.file,guard.sha256,check);
    const ports={...files,...discovery,...probe,integrationDigest:digest.integrationDigest,
      prepareHostIntegrationInvitation:(home,file,health,fingerprint)=>files.prepareHostSuccessorInvitation(home,file,health,fingerprint,renewalFence),
      acceptHostIntegrationApproval:(home,id,approval,endpoint)=>files.acceptHostSuccessorApproval(home,id,approval,endpoint,renewalFence),
      configureHostIntegrationProfile:(home,id)=>files.configureHostSuccessorProfile(home,id,renewalFence)};
    const renewalGuard={spec:guard.spec,file:guard.file,sha256:guard.sha256,workStopAtMs:guard.workStopAtMs,now:guard.now,
      readPinned:(...args)=>guard.readPinned(...args),assertCurrent:check};
    try{await runSuccessorRenewal({guard:renewalGuard,exchange,ports,home:c.hostHome,nativeDirectory:c.nativeDirectory,credentialReady,runHost,event});}
    finally{event('host_operations_stopping',{normalStopRequested:stopped});}
  }catch(e){operationErrors.push(e);}finally{
    clearInterval(monitor);stop();
    const results=await Promise.allSettled([transport?.stop(),presence?.stop(),connector?.close()]);
    for(const r of results)if(r.status==='rejected')cleanupErrors.push(r.reason);
    attempt(()=>{if(db&&oldBytes!==undefined&&snapshot(db,guard.spec.boundedTestAuthorization.successor.original.effectId)!==oldBytes)throw Error('Retained Host evidence changed; unknown remains held');});
    attempt(()=>db?.close());key?.fill(0);
    if(writer)attempt(()=>{let current;try{current=fs.lstatSync(writer.file);}finally{fs.closeSync(writer.fd);}if(current.dev!==writer.stat.dev||current.ino!==writer.stat.ino)throw Error('Host writer identity changed');fs.unlinkSync(writer.file);});
    if(log!==undefined)attempt(()=>fs.closeSync(log));
    for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.removeListener(signal,stop);
  }
  if(cleanupErrors.length)throw new AggregateError([...operationErrors,...cleanupErrors],'Host cleanup not fully confirmed; admission remains consumed');
  if(operationErrors.length)throw operationErrors[0];
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(()=>{
  process.stderr.write(JSON.stringify({event:'successor_host_stopped',executionOutcome:'requires_original_operation_accounting',automaticRetry:false})+'\n');process.exitCode=1;
});
