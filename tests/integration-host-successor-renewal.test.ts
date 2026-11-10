import {expect,it} from 'vitest';
import {randomUUID,createHash} from 'node:crypto';
import {chmodSync,readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import type {IntegrationCommand,Host2ExecutionTicket} from '@anyvia/contracts/integration';
import {integrationBindingDigest,integrationDigest,integrationPayloadDigest,signHost2Ticket} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {HostSuccessorRenewalFence} from '../apps/agent-host/src/integration-successor-renewal.js';
import {assertHostConnectionClosed} from '../apps/agent-host/src/integration-pairing-renewal.js';
import {prepareHostIntegrationInvitation,acceptHostIntegrationApproval,configureHostIntegrationProfile,prepareHostSuccessorInvitation,acceptHostSuccessorApproval,configureHostSuccessorProfile} from '../apps/agent-host/src/integration-pairing-files.js';
import {readHostFile,writeHostFileExclusive} from '../apps/agent-host/src/private-file.js';
import {enrolledIntegrationHostFixture} from './helpers/integration-host-pairing-fixture.js';
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));

it('renews through real Host file ports with one explicitly retained unknown, while ordinary renewal and any other unknown remain blocked',async()=>{
  const f=await enrolledIntegrationHostFixture(),socket=createServer(),endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-PUBLIC-successor-'+process.pid:join(f.root,'successor.sock');
  let db:Database.Database|undefined;
  try{
    await new Promise<void>((resolve,reject)=>{socket.once('error',reject);socket.listen(endpoint,resolve);});if(process.platform!=='win32')chmodSync(endpoint,0o600);
    const first=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now),approval=f.approve(first.invite);
    acceptHostIntegrationApproval(f.home,first.invite.inviteId,approval,endpoint,f.now);configureHostIntegrationProfile(f.home,first.invite.inviteId,f.now);
    db=new Database(join(f.home,'journal.sqlite'));const journal=new IntegrationHostJournal(db,Buffer.from(readHostFile(join(f.home,'integration-journal.key')).toString('utf8').trim(),'base64'));
    const command=structuredClone(vectors.requests.find((c:IntegrationCommand)=>c.operation==='task.create')) as IntegrationCommand<'task.create'>;
    const invite=first.invite;
    for(const k of ['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','authorityEpoch']as const)command[k]=invite[k];
    command.operationId=randomUUID();command.workspaceId=invite.workspaces[0]!.id;command.payload.input.memoryPackets=[];command.payload.input.artifactRefs=[];
    command.payload.target.id=command.workspaceId;command.payloadDigest=integrationPayloadDigest(command);
    const effectId='integration:'+integrationDigest([command.tenantId,command.actorId,command.connectionId,command.operationId]).slice(7);
    const add=(effect:string,c=command)=>{
      const ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId:effect,origin:{kind:'personal_dispatch',id:effect},tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,octodeskInstanceId:c.octodeskInstanceId,workspaceId:c.workspaceId,operationId:c.operationId,grantRef:c.grantRef,authorityEpoch:c.authorityEpoch,commandDigest:integrationDigest(c),bindingDigest:integrationBindingDigest(c),issuedAt:f.now-20000,expiresAt:f.now-10000};
      journal.receive({effectId:effect,command:c,ticket,signedTicket:signHost2Ticket(ticket,f.file.issuerKid,f.gatewayKeys.privateKey),bootId:'PUBLIC-old'});journal.handoff(effect,'PUBLIC-old');
    };add(effectId);
    const before=()=>JSON.stringify(['integration_inbox','integration_receipts','integration_queries'].map(t=>db!.prepare(`SELECT * FROM ${t} WHERE effect_id=?`).all(effectId))),original=before();
    const later=approval.grantExpiresAt+1,bindings={connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,nativeInstanceId:command.octodeskInstanceId,workspaceId:command.workspaceId};
    const text='PUBLIC fixture approval: one additional Task and one provider attempt, old unknown retained.';
    const raw={format:'anyvia.owner-test-window/1',windowId:randomUUID(),ownerStartAuthorized:true,startAtMs:later,hardStopAtMs:later+2700000,
      successorCandidateFiles:{runtimeManifest:join(f.home,'PUBLIC-runtime-manifest.json')},boundedTestAuthorization:{bindings,previousApprovalDigest:integrationDigest(approval).slice(7),
        successor:{connectionId:command.connectionId,bindingsDigest:integrationDigest(bindings),operationId:randomUUID(),issuedAt:later,expiresAt:later+2700000,maxCostMicros:'20000',
          original:{effectId,operationId:command.operationId,taskId:'PUBLIC-old-task',runId:'PUBLIC-old-run'},approval:{kind:'explicit_owner_chat',text,textDigest:integrationDigest(text),maximumNewTasks:1,maximumProviderAttempts:1}}}};
    const file=join(f.home,'PUBLIC-successor-window.json'),bytes=JSON.stringify(raw),sha=createHash('sha256').update(bytes).digest('hex'),base=join(f.home,'.anyvia-owner-window-'+raw.windowId);
    writeHostFileExclusive(file,bytes);writeHostFileExclusive(base+'.admitted.json',JSON.stringify({format:'anyvia.owner-test-window-admission/1',windowId:raw.windowId,windowSha256:sha}));
    writeHostFileExclusive(base+'.host-participant.json',JSON.stringify({format:'anyvia.successor-host-participant/1',windowId:raw.windowId,windowSha256:sha,pid:process.pid}));
    let stopped=false;const fence=HostSuccessorRenewalFence.create(f.home,file,sha,()=>{if(stopped)throw Error('PUBLIC stopped');},()=>later);
    expect(()=>assertHostConnectionClosed(f.home,command.connectionId)).toThrow('DELIVERY_UNKNOWN');
    expect(()=>assertHostConnectionClosed(f.home,command.connectionId,fence)).not.toThrow();
    expect(()=>assertHostConnectionClosed(f.home,command.connectionId,{assertScope:()=>{},retains:()=>true} as unknown as HostSuccessorRenewalFence)).toThrow('AUTH_REVOKED');
    const body={...f.file.proposal.body,inviteId:randomUUID(),grantRef:randomUUID(),nonce:randomUUID(),expiresAt:later+600000,maxGrantExpiresAt:raw.hardStopAtMs},proposal=prepareHostIntegrationPairingProposal(body,f.gatewayKeys.privateKey),renewalFile=prepareHostIntegrationPairingFile(proposal,f.file.placement,f.file.issuerKid,f.gatewayKeys.privateKey);
    expect(()=>prepareHostIntegrationInvitation(f.home,renewalFile,f.health,f.health.fingerprint,later)).toThrow('DELIVERY_UNKNOWN');
    const renewed=prepareHostSuccessorInvitation(f.home,renewalFile,f.health,f.health.fingerprint,fence,later),approved=f.approve(renewed.invite,later);
    expect(()=>acceptHostIntegrationApproval(f.home,renewed.invite.inviteId,approved,endpoint,later)).toThrow('DELIVERY_UNKNOWN');
    acceptHostSuccessorApproval(f.home,renewed.invite.inviteId,approved,endpoint,fence,later);
    expect(()=>configureHostIntegrationProfile(f.home,renewed.invite.inviteId,later)).toThrow('DELIVERY_UNKNOWN');
    expect(configureHostSuccessorProfile(f.home,renewed.invite.inviteId,fence,later).config.integrations).toHaveLength(1);expect(before()).toBe(original);
    add('PUBLIC-second-unknown',{...command,operationId:randomUUID()});expect(()=>assertHostConnectionClosed(f.home,command.connectionId,fence)).toThrow('DELIVERY_UNKNOWN');
    stopped=true;expect(()=>fence.assertScope(f.home,command.connectionId)).toThrow('PUBLIC stopped');expect(before()).toBe(original);
  }finally{db?.close();await new Promise<void>(r=>socket.close(()=>r()));await f.close();}
});
