import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {setInterval,clearInterval} from 'node:timers';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = message => { throw Error(message); };
const identity = s => `${s.dev}:${s.ino}`;
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };

/** Operational observation only. This does not create a Gateway authorization
 * or install an execution authority. The Gateway owns the sole Root admission. */
export class SuccessorHostParticipant {
  constructor(file, expected, {now = Date.now, monotonic = () => performance.now()} = {}) {
    this.file = file; this.sha256 = expected; this.now = now; this.monotonic = monotonic;
    this.closed = false; this.files = new Map();
    if (!path.isAbsolute(file) || path.resolve(file) !== file || !/^[a-f0-9]{64}$/.test(expected)) fail('Explicit window required');
    const raw = this.readPinned(file, expected); this.spec = freeze(JSON.parse(raw));
    const s = this.spec, p = s.boundedTestAuthorization;
    if (s.format !== 'anyvia.owner-test-window/1' || s.ownerStartAuthorized !== true ||
        !/^[a-f0-9-]{36}$/.test(s.windowId) || !Number.isSafeInteger(s.startAtMs) || !Number.isSafeInteger(s.hardStopAtMs) ||
        s.hardStopAtMs <= s.startAtMs || s.hardStopAtMs - s.startAtMs > 2700000 ||
        !p?.successor || p.successor.operationId === p.successor.original?.operationId ||
        !s.successorCandidateFiles?.runtimeManifest) fail('Successor window required');
    const manifest = s.successorCandidateFiles.runtimeManifest;
    if (!path.isAbsolute(manifest) || path.resolve(manifest) !== manifest) fail('Explicit manifest required');
    this.base = path.join(path.dirname(manifest), '.anyvia-owner-window-' + s.windowId);
    const directory = fs.lstatSync(path.dirname(this.base));
    if (!directory.isDirectory() || directory.isSymbolicLink() || fs.realpathSync(path.dirname(this.base)) !== path.dirname(this.base) ||
        process.getuid && (directory.uid !== process.getuid() || (directory.mode & 0o022) !== 0)) fail('Private participant directory required');
    this.directoryIdentity = identity(directory);
    this.admissionFile = this.base + '.admitted.json';
    const admission = JSON.parse(this.readPinned(this.admissionFile));
    if (admission.format !== 'anyvia.owner-test-window-admission/1' || admission.windowId !== s.windowId || admission.windowSha256 !== expected) fail('Root admission absent or changed');
    this.workStopAtMs = Math.min(s.startAtMs + 2400000, s.hardStopAtMs - 300000);
    this.wall = this.firstWall = now(); this.mono = this.firstMono = monotonic();
    if (this.wall < s.startAtMs || this.wall > s.startAtMs + 120000) { this.close(); fail('Participant admission too late'); }
    this.assertCurrent();
    // Never delete or reuse this marker, including when a process dies before
    // opening the journal. A participant cannot resume another process's work.
    this.participantFile = this.base + '.host-participant.json';
    const bytes = JSON.stringify({format:'anyvia.successor-host-participant/1',windowId:s.windowId,
      windowSha256:expected,pid:process.pid,nonce:randomUUID()}) + '\n';
    this.exclusive(this.participantFile, bytes); this.readPinned(this.participantFile);
    this.assertCurrent();
  }
  readPinned(file, expected) {
    const before = fs.lstatSync(file), previous = this.files.get(file);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1 || before.size > 262144 || fs.realpathSync(file) !== file ||
        process.getuid && (before.uid !== process.getuid() || (before.mode & 0o022) !== 0)) fail('Participant file invalid');
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const opened = fs.fstatSync(fd), bytes = fs.readFileSync(fd), digest = sha(bytes), after = fs.fstatSync(fd);
      if (identity(opened) !== identity(before) || identity(after) !== identity(before) || after.size !== bytes.length ||
          expected && digest !== expected || previous && (previous.identity !== identity(before) || previous.sha256 !== digest)) fail('Participant file changed');
      this.files.set(file, {identity:identity(before),sha256:digest}); return bytes;
    } finally { fs.closeSync(fd); }
  }
  exclusive(file, bytes) {
    const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  assertCurrent() {
    if (this.closed) fail('Participant stopped');
    try {
      const dir = fs.lstatSync(path.dirname(this.base));
      if (!dir.isDirectory() || dir.isSymbolicLink() || identity(dir) !== this.directoryIdentity || fs.realpathSync(path.dirname(this.base)) !== path.dirname(this.base)) fail('Participant directory changed');
      for (const file of this.files.keys()) this.readPinned(file);
      const exchange = path.join(path.dirname(this.file), 'exchange', this.spec.windowId);
      for (const file of [this.base+'.stopped.json', this.file+'.bounded-test-stop-latch.json',
        path.join(exchange,'owner-stop.request.json'), path.join(exchange,'native-stop-result.json')]) {
        try { fs.lstatSync(file); fail('Window stopped'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      }
      const wall = this.now(), mono = this.monotonic();
      if (!Number.isFinite(wall) || !Number.isFinite(mono) || wall < this.wall || mono < this.mono || wall >= this.workStopAtMs ||
          mono - this.firstMono >= this.workStopAtMs - this.firstWall) fail('Window expired or clock changed');
      this.wall = wall; this.mono = mono;
    } catch (error) { this.close(); throw error; }
  }
  close() {
    this.closed = true;
    if (!this.base) return;
    const directory=fs.lstatSync(path.dirname(this.base));
    if(!directory.isDirectory()||directory.isSymbolicLink()||identity(directory)!==this.directoryIdentity||fs.realpathSync(path.dirname(this.base))!==path.dirname(this.base)) fail('Cannot persist stop in changed directory');
    try { this.exclusive(this.base+'.stopped.json',JSON.stringify({format:'anyvia.owner-test-window-stopped/1',
      windowId:this.spec.windowId,windowSha256:this.sha256,closedAt:this.now()})+'\n'); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

/** Restriction facade, not a substitute supervisor. Every accepted operation
 * still enters the production supervisor, signed-ticket checks and Native gate.
 * The old journal is neither enumerated nor flushed by this transport. */
export function scopedSuccessorSupervisor(supervisor, guard, digest) {
  const {bindings:b,successor:p} = guard.spec.boundedTestAuthorization;
  const effectId = 'integration:' + digest([b.tenantId,b.actorId,b.connectionId,p.operationId]).slice(7);
  if (effectId === p.original.effectId) fail('Successor effect collides with retained task');
  const matches = (effect, value) => effect === effectId && value && value.operationId === p.operationId && value.operation === 'task.create' &&
    value.tenantId === b.tenantId && value.actorId === b.actorId && value.deviceId === b.deviceId && value.hostId === b.hostId &&
    value.connectionId === b.connectionId && value.connectionEpoch === b.connectionEpoch && value.octodeskInstanceId === b.nativeInstanceId &&
    value.workspaceId === b.workspaceId;
  const current = () => guard.assertCurrent();
  let executionOffered=false;
  return {effectId, facade:{
    journal:{pending:() => {current();return supervisor.journal.pending(effectId);},
      acknowledge:position => {current();if (!supervisor.journal.pending(effectId).some(row => row.position === position)) fail('Unrelated receipt acknowledgement');supervisor.journal.acknowledge(position);}},
    execute:async(effect,ticket,command) => {
      current();if (!matches(effect,command)) return null;
      // Even a failed prepare is not permission to offer this task again.
      if(executionOffered)return supervisor.journal.get(effect)?supervisor.reconcile(effect,current):null;
      executionOffered=true;return supervisor.execute(effect,ticket,command);
    },
    reconcileHandle:async(effect,handle) => {current();if (!matches(effect,handle)) return;await supervisor.reconcileHandle(effect,handle);current();},
  }};
}

/** Presence only: hello + heartbeat. No legacy HostJournal, prepare/execute,
 * recovery, stream ACK, receipt, Source relay or Strong relay is installed. */
export async function startSuccessorPresence({config,guard,WebSocket,hostFrames,HostFrameAssembler,onFailure}) {
  guard.assertCurrent();
  const url = new URL('/v1/execution/host/ws',config.gateway);
  if (url.protocol !== 'https:' || url.username || url.password || config.proxy) fail('Direct same-Host TLS endpoint required');
  url.protocol = 'wss:';
  const socket = new WebSocket(url,{ca:config.ca,cert:config.cert,key:config.key,minVersion:'TLSv1.3',rejectUnauthorized:true,
    perMessageDeflate:false,maxPayload:1048576,handshakeTimeout:10000,
    headers:{'x-anyvia-tenant':config.hello.tenant_id,'x-anyvia-node':config.hello.node_id}});
  let epoch = null, heartbeat, stopping = false, timer, failureReported=false;
  const done = new Promise(resolve => socket.once('close',resolve));
  const send = value => {guard.assertCurrent();if(socket.readyState!==WebSocket.OPEN) fail('Host presence closed');for(const frame of hostFrames(value,randomUUID()))socket.send(frame);};
  const ready = new Promise((resolve,reject) => {
    const failed = e => {clearTimeout(timer);reject(e);if(!stopping&&!failureReported){failureReported=true;onFailure(e);}socket.close();};
    const assembler = new HostFrameAssembler();
    timer = setTimeout(()=>failed(Error('Host presence startup timed out')),15000);
    socket.once('open',()=>{try{send({...config.hello,telemetry:false});}catch(e){failed(e);}});
    socket.on('error',failed);
    socket.once('close',()=>{clearInterval(heartbeat);if(!stopping)failed(Error('Host presence lost; no automatic reconnect'));});
    socket.on('message',bytes=>{try{
      guard.assertCurrent();const value=assembler.accept(Buffer.from(bytes),Date.now());if(value===null)return;
      if(epoch!==null || value.kind!=='welcome' || !/^[1-9][0-9]*$/.test(value.connection_epoch) ||
          !Number.isSafeInteger(value.server_time) || Math.abs(value.server_time-Date.now())>2000) fail('Unexpected Host presence message');
      epoch=value.connection_epoch;clearTimeout(timer);
      const beat=()=>{try{send({kind:'heartbeat',connection_epoch:epoch});}catch(e){failed(e);}};
      beat();heartbeat=setInterval(beat,5000);resolve();
    }catch(e){failed(e);}});
  });
  try {await ready;} catch(e) {stopping=true;clearTimeout(timer);clearInterval(heartbeat);socket.close();await done;throw e;}
  return {epoch:()=>epoch,stop:async()=>{stopping=true;clearInterval(heartbeat);socket.close(1001);await done;}};
}

/** The current Native process exports this observation through its real local
 * IPC. This file is only a waiting signal; Native assertReady remains authority. */
export function nativeCredentialApprovalDigest(digest) {
  if(typeof digest!=='string'||!/^(?:sha256:)?[a-f0-9]{64}$/.test(digest))fail('Exact approval digest required');
  return digest.startsWith('sha256:')?digest.slice(7):digest;
}
export function assertCredentialObservation(value, expected) {
  const keys=['format','windowId','windowSha256','processNonce','pid','createdAt','nativeRuntimeDigest','connectionId','approvalDigest','fingerprint','phase','challenge','state','legacyQueryAuthorizesExecution'];
  if (!value || Object.keys(value).sort().join(',')!==keys.sort().join(',') || value.format!=='anyvia.native-successor-credential-observation/1' ||
      value.state!=='ready' || value.legacyQueryAuthorizesExecution!==false ||
      !Number.isSafeInteger(expected.pid)||expected.pid<1||![1,2].includes(expected.phase)||!/^[a-f0-9]{64}$/.test(expected.approvalDigest)||
      ['pid','phase'].some(k=>value[k]!==expected[k])||
      ['windowId','windowSha256','processNonce','createdAt','nativeRuntimeDigest','connectionId','approvalDigest','fingerprint','challenge'].some(k=>typeof expected[k]!=='string'||!expected[k]||value[k]!==expected[k])) fail('Current normal credential preparation required');
}

export async function waitForCredentialObservation({exchange,guard,expected,stem,pause=ms=>new Promise(r=>setTimeout(r,ms))}) {
  for (;;) {guard.assertCurrent();const value=exchange.readPublic(stem);if(value!==null){assertCredentialObservation(value,expected);return value;}await pause(250);}
}

/** Use production transport, but its flush dispatch is permanently restricted
 * to the same effect and checks the boundary immediately before TLS write/ACK. */
export function successorTransportClass(IntegrationHostTransport) {
  return class extends IntegrationHostTransport {
    constructor(config,supervisor,epoch,schemaDigest,guard,digest){
      const scoped=scopedSuccessorSupervisor(supervisor,guard,digest);
      super(config,scoped.facade,epoch,schemaDigest);
      this.effectId=scoped.effectId;this.guard=guard;
    }
    async flush(){await this.flushEffect(this.effectId,()=>this.guard.assertCurrent());}
    async cycle(){this.guard.assertCurrent();await super.cycle();this.guard.assertCurrent();}
  };
}

/** Sequence only. The caller supplies the real product pairing functions and
 * actual Native observer, never a synthetic readiness flag in live operation. */
export async function runSuccessorRenewal({guard,exchange,ports,home,nativeDirectory,credentialReady,runHost,event=()=>{},pause=ms=>new Promise(r=>setTimeout(r,ms))}){
  const policy=guard.spec.boundedTestAuthorization,b=policy.bindings;
  const receive=async stem=>{for(;;){guard.assertCurrent();const value=exchange.readPublic(stem);if(value!==null)return value;await pause(250);}};
  // The first observation is required before this operator signals that Root
  // may be ordinarily unlocked. It cannot perform the unlock itself.
  await credentialReady(1,'sha256:'+policy.previousApprovalDigest);guard.assertCurrent();
  exchange.writePublic('host-initial-credentials-observed',{format:'anyvia.successor-preparation/1',windowId:guard.spec.windowId,phase:1});
  const predecessor=await receive('predecessor-invite');
  if(predecessor.inviteId!==policy.predecessorInvite.inviteId||ports.integrationDigest(predecessor)!==policy.predecessorInvite.inviteDigest||
      predecessor.connectionId!==b.connectionId||predecessor.connectionEpoch!==b.connectionEpoch||predecessor.hostId!==b.hostId||
      predecessor.hostFingerprint!==b.hostFingerprint||predecessor.instanceFingerprint!==b.nativeFingerprint)fail('Predecessor changed');
  const owner=await receive('owner-renewal-public'),health=await receive('native-public-health');guard.assertCurrent();
  const prepared=ports.prepareHostIntegrationInvitation(home,owner,health,b.nativeFingerprint),invite=prepared.invite;
  if(invite.connectionId!==b.connectionId||invite.connectionEpoch!==b.connectionEpoch||prepared.hostFingerprint!==b.hostFingerprint||
      prepared.nativeFingerprint!==b.nativeFingerprint||invite.maxGrantExpiresAt>guard.spec.hardStopAtMs||invite.inviteId===predecessor.inviteId)fail('Renewal target changed');
  exchange.writePublic('host-renewal-invite',JSON.parse(guard.readPinned(prepared.invitePath)));
  const approval=await receive('native-approval');guard.assertCurrent();
  const located=ports.discoverOctodeskIntegrationEndpoint(nativeDirectory);
  const accepted=ports.acceptHostIntegrationApproval(home,invite.inviteId,approval,located.endpoint);guard.assertCurrent();
  if(accepted.approval.grantExpiresAt>guard.spec.hardStopAtMs||accepted.approval.grantRef!==invite.grantRef||
      accepted.invite.inviteId!==invite.inviteId||accepted.approval.connectionId!==b.connectionId)fail('Renewal approval changed');
  const configured=ports.configureHostIntegrationProfile(home,invite.inviteId);
  exchange.writePublic('host-renewal-approval',{format:'anyvia.host.integration-pairing-completion/1',invite:accepted.invite,approval:accepted.approval});
  const ready=await receive('owner-probe-ready');if(ready.setupId!==invite.inviteId||ready.connectionId!==b.connectionId)fail('Probe target changed');
  guard.assertCurrent();const probe=await ports.probeIntegrationHost(configured.config);guard.assertCurrent();
  exchange.writePublic('host-probe-result',{format:'anyvia.owner-test-host-probe/1',setupId:invite.inviteId,connectionId:b.connectionId,manifestDigest:probe.manifestDigest});
  const active=await receive('owner-state-renewal-active');
  if(active.details?.setupId!==invite.inviteId)fail('Active renewal changed');
  await credentialReady(2,ports.integrationDigest(accepted.approval));guard.assertCurrent();
  if(guard.workStopAtMs-guard.now()<480000)fail('Less than eight work minutes remain');
  event('second_normal_credential_preparation_observed');
  await runHost(configured.configPath,bootId=>{
    guard.assertCurrent();exchange.writePublic('host-run-ready',{format:'anyvia.owner-test-host-running/1',connectionId:b.connectionId,
      inviteId:invite.inviteId,configSha256:sha(guard.readPinned(configured.configPath)),bootId});
  });
}
