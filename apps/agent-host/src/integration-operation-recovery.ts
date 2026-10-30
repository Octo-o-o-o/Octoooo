import {createHash,createPublicKey,type KeyObject} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {canonicalHost,closedObject,HostError} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,type IntegrationCommand} from '@anyvia/contracts/integration';
import {assertIntegrationDigest,integrationBindingDigest,integrationDigest,verifyHost2Ticket} from '@anyvia/contracts/integration-digest';
import {readIntegrationJournalEntry,type IntegrationJournalEntry} from './integration-journal.js';
import {verifyRetainedHostSetupConfiguration} from './host-enrollment.js';
import {assertHostDirectory,createHostDirectory,readHostFile,writeHostFileExclusive} from './private-file.js';

/** Returns the EXISTING SDK command body, never a ticket, receipt or retry.
 * Native must independently verify it and atomically fence an absent expired
 * operation. Export alone does not establish non-execution or resolve unknown. */
export function retainedOperationRecoveryBody(entry:IntegrationJournalEntry|null,trust:{tenantId:string;hostId:string;authorityEpoch:string;keys:ReadonlyMap<string,KeyObject>},now:number):{command:IntegrationCommand;signedTicket:string} {
  if(!entry||entry.phase!=='handoff'||entry.receipt!==null||!Number.isSafeInteger(now))throw new HostError('DELIVERY_UNKNOWN');
  const{command,ticket}=verifiedRetainedIntegrationEntry(entry,trust);
  if(command.deadline>=now||ticket.expiresAt>=now)throw new HostError('AUTH_REVOKED');
  if(command.operation!=='task.create'||command.workspaceId===null||ticket.namespaceTarget)throw new HostError('CAPABILITY_UNVERIFIED');
  const p=(command as IntegrationCommand<'task.create'>).payload,b=p.budget;
  if(p.continuationOf!==null||p.target.id!==command.workspaceId||p.input.memoryPackets.length||p.input.artifactRefs.length||b.maxIterations!==1||b.maxIdleIterations>1||b.maxDurationMs>300000||BigInt(b.maxTokens)>65792n||BigInt(b.maxCostMicros)>20000n||b.maxToolCalls!==0||b.maxParallel!==1||!b.hardCostCap)throw new HostError('CAPABILITY_UNVERIFIED');
  return {command,signedTicket:entry.signedTicket};
}

/** Signature/binding validation only; ticket expiry is not new query authority. */
export function verifiedRetainedIntegrationEntry(entry:IntegrationJournalEntry|null,trust:{tenantId:string;hostId:string;authorityEpoch:string;keys:ReadonlyMap<string,KeyObject>}){
  if(!entry||!['handoff','receipt'].includes(entry.phase))throw new HostError('DELIVERY_UNKNOWN');
  const command=decodeIntegrationCommand(entry.command),ticket=verifyHost2Ticket(entry.signedTicket,trust.keys);
  assertIntegrationDigest(command);
  if(ticket.effectId!==entry.effectId||ticket.tenantId!==trust.tenantId||ticket.hostId!==trust.hostId||ticket.authorityEpoch!==trust.authorityEpoch||ticket.commandDigest!==integrationDigest(command)||ticket.bindingDigest!==integrationBindingDigest(command)||canonicalHost(ticket)!==canonicalHost(entry.ticket))throw new HostError('TARGET_CHANGED');
  for(const name of ['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','workspaceId','operationId','grantRef','authorityEpoch'] as const)if(ticket[name]!==command[name])throw new HostError('TARGET_CHANGED');
  return{command,ticket};
}

/** Private input: {home,effectId}. Uses the original enrollment trust and a
 * SQLite read-only connection; the live Host writer and its unknown row stay. */
export function exportRetainedIntegrationOperation(input:unknown,now:number=Date.now()) {
  const v=closedObject(input,['home','effectId']);
  if(typeof v.home!=='string'||typeof v.effectId!=='string'||v.effectId.length>256)throw new HostError('INVALID_REQUEST');
  const home=v.home,effectId=v.effectId;assertHostDirectory(home);
  const base=JSON.parse(readHostFile(join(home,'host-config.json')).toString('utf8')) as {home:string;authority_epoch:string;trusted_keys:Array<{kid:string;file:string}>;transport:{hello:{tenant_id:string;node_id:string}}};
  if(base.home!==home)throw new HostError('TARGET_CHANGED');verifyRetainedHostSetupConfiguration(base);
  const key=Buffer.from(readHostFile(join(home,'integration-journal.key')).toString('utf8').trim(),'base64');
  let bytes:string;
  try {
    const db=new Database(join(home,'journal.sqlite'),{readonly:true,fileMustExist:true});
    try { bytes=canonicalHost(retainedOperationRecoveryBody(readIntegrationJournalEntry(db,key,effectId),{tenantId:base.transport.hello.tenant_id,hostId:base.transport.hello.node_id,authorityEpoch:base.authority_epoch,keys:new Map(base.trusted_keys.map(k=>[k.kid,createPublicKey(readHostFile(k.file))]))},now))+'\n'; }
    finally {db.close();}
  }finally {key.fill(0);}
  const directory=join(home,'operation-recovery');if(!existsSync(directory))createHostDirectory(directory);assertHostDirectory(directory);
  const path=join(directory,integrationDigest(effectId).slice(7)+'.json');
  if(existsSync(path)){if(readHostFile(path).toString('utf8')!==bytes)throw new HostError('IDEMPOTENCY_CONFLICT');}
  else writeHostFileExclusive(path,bytes);
  if(readHostFile(path).toString('utf8')!==bytes)throw new HostError('RESTORE_QUARANTINED');
  return {path,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:Buffer.byteLength(bytes),exported:true,originalOperationStillUnknown:true};
}
