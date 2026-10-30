import {expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {chmodSync,readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import type {IntegrationCommand,Host2ExecutionTicket} from '@anyvia/contracts/integration';
import {integrationBindingDigest,integrationDigest,integrationPayloadDigest,signHost2Ticket,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {assertHostConnectionClosed} from '../apps/agent-host/src/integration-pairing-renewal.js';
import {prepareHostIntegrationInvitation,acceptHostIntegrationApproval,configureHostIntegrationProfile} from '../apps/agent-host/src/integration-pairing-files.js';
import {readHostFile} from '../apps/agent-host/src/private-file.js';
import {enrolledIntegrationHostFixture} from './helpers/integration-host-pairing-fixture.js';
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));

it('keeps both original private credential/profile files and selects the single same-connection renewal head through normal Host imports',async()=>{
  const f=await enrolledIntegrationHostFixture(),socket=createServer(),endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-PUBLIC-renewal-'+process.pid:join(f.root,'renewal.sock');let db:Database.Database|undefined;
  try{
    await new Promise<void>((resolve,reject)=>{socket.once('error',reject);socket.listen(endpoint,resolve);});if(process.platform!=='win32')chmodSync(endpoint,0o600);
    const initial=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now),raw=f.approve(initial.invite),{proof:_proof,bindingDigest:_binding,scopeDigest:_scope,...body}=raw;void _proof;void _binding;void _scope;
    const approval=signIntegrationPairingApproval({...body,purposes:[]},f.nativeKeys.privateKey);acceptHostIntegrationApproval(f.home,initial.invite.inviteId,approval,endpoint,f.now);const old=configureHostIntegrationProfile(f.home,initial.invite.inviteId,f.now),oldProfile=old.config.integrations[0]!,oldBytes=readHostFile(oldProfile.credentialFile),later=f.now+3600001;
    db=new Database(join(f.home,'journal.sqlite'));new IntegrationHostJournal(db,Buffer.from(readHostFile(join(f.home,'integration-journal.key')).toString('utf8').trim(),'base64'));
    const newBody={...f.file.proposal.body,inviteId:randomUUID(),grantRef:randomUUID(),nonce:randomUUID(),purposes:[],expiresAt:later+600000,maxGrantExpiresAt:later+3600000},proposal=prepareHostIntegrationPairingProposal(newBody,f.gatewayKeys.privateKey),file=prepareHostIntegrationPairingFile(proposal,f.file.placement,f.file.issuerKid,f.gatewayKeys.privateKey);
    const renewal=prepareHostIntegrationInvitation(f.home,file,f.health,f.health.fingerprint,later);expect(renewal.renewalOf).toBe(initial.invite.inviteId);expect(renewal.invite.connectionEpoch).toBe(initial.invite.connectionEpoch);expect(()=>prepareHostIntegrationInvitation(f.home,{...file,proposal:{...proposal,body:{...newBody,purposes:['user-request']}}},f.health,f.health.fingerprint,later)).toThrow();
    const approved=f.approve(renewal.invite,later);acceptHostIntegrationApproval(f.home,renewal.invite.inviteId,approved,endpoint,later);const configured=configureHostIntegrationProfile(f.home,renewal.invite.inviteId,later);
    expect(configured.config.integrations).toHaveLength(1);expect(configured.config.integrations[0]!.binding).toEqual(oldProfile.binding);expect(JSON.parse(readHostFile(configured.config.integrations[0]!.credentialFile).toString('utf8')).credentialId).toBe(approved.credentialId);expect(readHostFile(oldProfile.credentialFile)).toEqual(oldBytes);expect(JSON.parse(readHostFile(join(f.home,'integration-pairings',integrationDigest(initial.invite.inviteId).slice(7),'approval.json')).toString('utf8'))).toEqual(approval);
    expect(configureHostIntegrationProfile(f.home,renewal.invite.inviteId,later)).toEqual(configured);
  }finally{db?.close();await new Promise<void>(resolve=>socket.close(()=>resolve()));await f.close();}
});

it('requires an original terminal receipt and its Gateway ACK before Host can sign any same-connection renewal',async()=>{
  const f=await enrolledIntegrationHostFixture();let db:Database.Database|undefined;
  try{
    const first=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now),command=structuredClone(vectors.requests.find((v:IntegrationCommand)=>v.operation==='task.create'))as IntegrationCommand<'task.create'>;
    command.connectionId=first.invite.connectionId;command.payloadDigest=integrationPayloadDigest(command);
    // The ordinary configuration step creates the original private journal key.
    const {randomBytes}=await import('node:crypto'),{writeHostFileExclusive}=await import('../apps/agent-host/src/private-file.js');writeHostFileExclusive(join(f.home,'integration-journal.key'),randomBytes(32).toString('base64')+'\n');
    db=new Database(join(f.home,'journal.sqlite'));const journal=new IntegrationHostJournal(db,Buffer.from(readHostFile(join(f.home,'integration-journal.key')).toString('utf8').trim(),'base64'));
    const ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId:'PUBLIC-old-effect',origin:{kind:'personal_dispatch',id:'PUBLIC-original-dispatch'},tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,octodeskInstanceId:command.octodeskInstanceId,workspaceId:command.workspaceId,operationId:command.operationId,grantRef:command.grantRef,authorityEpoch:command.authorityEpoch,commandDigest:integrationDigest(command),bindingDigest:integrationBindingDigest(command),issuedAt:f.now-20000,expiresAt:f.now-10000};
    journal.receive({effectId:ticket.effectId,command,ticket,signedTicket:signHost2Ticket(ticket,f.file.issuerKid,f.gatewayKeys.privateKey),bootId:'PUBLIC-old-boot'});journal.handoff(ticket.effectId,'PUBLIC-old-boot');expect(()=>assertHostConnectionClosed(f.home,command.connectionId)).toThrow('DELIVERY_UNKNOWN');
    const receipt={...vectors.receipt,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,operationId:command.operationId,operation:command.operation,payloadDigest:command.payloadDigest,deliveryState:'rejected',executionState:null,reason:'PUBLIC recovered expired operation',operationUsage:{costState:'observed',tokens:null,estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC original negative evidence')}};
    journal.record(ticket.effectId,receipt);expect(()=>assertHostConnectionClosed(f.home,command.connectionId)).toThrow('DELIVERY_UNKNOWN');journal.acknowledge(journal.pending()[0]!.position);expect(()=>assertHostConnectionClosed(f.home,command.connectionId)).not.toThrow();expect(journal.get(ticket.effectId)?.receipt).toEqual(receipt);
  }finally{db?.close();await f.close();}
});
