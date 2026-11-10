import {createPublicKey,createHash,randomUUID} from 'node:crypto';
import {openSync,closeSync,fstatSync,lstatSync,unlinkSync,writeFileSync,fsyncSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {types as utilTypes} from 'node:util';
import Database from 'better-sqlite3';
import {closedObject,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import type {IntegrationConnector} from '@anyvia/connector-api/integration';
import {IntegrationHostJournal,readIntegrationJournalEntry} from './integration-journal.js';
import {IntegrationHostSupervisor} from './integration-supervisor.js';
import {IntegrationHostTransport} from './integration-transport.js';
import type {HostTransportConfiguration} from './transport.js';
import {OctoDeskIntegrationConnector,type OctoDeskHostConfiguration} from './octodesk-connector.js';
import {readHostFile,assertHostDirectory} from './private-file.js';
import {resolveHostTransportCertificate} from './host-enrollment.js';
import {verifiedRetainedIntegrationEntry} from './integration-operation-recovery.js';
import {IntegrationReceiptRecoveryWindow} from './integration-receipt-recovery-window.js';
import {receiptRecoveryDiagnostic,type ReceiptRecoveryDiagnosticObserver,type ReceiptRecoveryDiagnosticPhase} from './integration-receipt-recovery-diagnostics.js';
import {receiptConflict} from './integration-receipt-conflict.js';

interface RecoveryConfiguration {format:string;home:string;authority_epoch:string;setup_only:boolean;integrations:OctoDeskHostConfiguration[];integration_journal_key:string;trusted_keys:Array<{kid:string;file:string}>;transport:HostTransportConfiguration&{key:string;ca:string;cert:string}}
function configuration(file:string){
  const value=JSON.parse(readHostFile(file).toString('utf8')) as RecoveryConfiguration;
  if(value.format!=='anyvia.agent-host/1'||value.setup_only!==false||!isAbsolute(value.home)||!Array.isArray(value.integrations)||!value.integrations.length||typeof value.integration_journal_key!=='string'||!Array.isArray(value.trusted_keys))throw new HostError('INVALID_REQUEST');
  assertHostDirectory(value.home);return value;
}
const trust=(config:RecoveryConfiguration)=>({tenantId:config.transport.hello.tenant_id,hostId:config.transport.hello.node_id,authorityEpoch:config.authority_epoch,keys:new Map(config.trusted_keys.map(k=>[k.kid,createPublicKey(readHostFile(k.file,false))]))});
function releaseWriter(fd:number,lock:string,identity:{dev:number;ino:number}){
  let matches:boolean;
  try{const current=lstatSync(lock);matches=current.dev===identity.dev&&current.ino===identity.ino;}finally{closeSync(fd);}
  if(!matches)throw new HostError('RESTORE_QUARANTINED');
  unlinkSync(lock);
}

/** Read-only preparation: no writer registration, socket, new ticket or
 * exported command body. It describes the original encrypted journal row. */
export function describeIntegrationReceiptRecovery(input:unknown){
  const v=closedObject(input,['configurationFile','effectId']);if(typeof v.configurationFile!=='string'||typeof v.effectId!=='string'||!v.effectId||v.effectId.length>256)throw new HostError('INVALID_REQUEST');
  const config=configuration(v.configurationFile),key=Buffer.from(readHostFile(config.integration_journal_key).toString('utf8').trim(),'base64'),db=new Database(join(config.home,'journal.sqlite'),{readonly:true,fileMustExist:true});
  try{
    const entry=readIntegrationJournalEntry(db,key,v.effectId),{command}=verifiedRetainedIntegrationEntry(entry,trust(config));
    return{format:'anyvia.host.integration-receipt-recovery-description/1',effectId:v.effectId,configurationFile:v.configurationFile,configurationSha256:createHash('sha256').update(readHostFile(v.configurationFile)).digest('hex'),commandDigest:integrationDigest(command),payloadDigest:command.payloadDigest,operationId:command.operationId,connectionId:command.connectionId,operation:command.operation,grantRef:command.grantRef,schemaDigest:command.schemaDigest,contractVersion:command.contractVersion,phase:entry!.phase,nativeIds:entry!.receipt?.nativeIds??null,originalRowPresent:true,executionStarted:false};
  }finally{db.close();key.fill(0);}
}

/** One existing effect, one native query, and only that effect's receipt ACKs.
 * No transport.start/hello/offers/Source/Strong/prepare/execute is reachable. */
export async function recoverIntegrationReceipt(inputPath:string,onDiagnostic?:ReceiptRecoveryDiagnosticObserver){
  if(onDiagnostic!==undefined&&(typeof onDiagnostic!=='function'||utilTypes.isAsyncFunction(onDiagnostic)))throw new HostError('INVALID_REQUEST');
  const window=new IntegrationReceiptRecoveryWindow(inputPath),config=configuration(window.configurationFile),target=window.target;
  const cert=resolveHostTransportCertificate(config),lock=join(config.home,'writer.lock');window.assertCurrent();
  const fd=openSync(lock,'wx',0o600),identity=fstatSync(fd);writeFileSync(fd,JSON.stringify({pid:process.pid,purpose:'one_original_integration_receipt',effectId:target.effectId})+'\n');fsyncSync(fd);
  let db:Database.Database|undefined,key:Buffer|undefined,connector:OctoDeskIntegrationConnector|undefined,transport:IntegrationHostTransport|undefined,interrupted=false,boundaryError:unknown;
  let retained:IntegrationHistoryReceipt|null=null,observed:IntegrationHistoryReceipt|null=null,diagnosticFence:(()=>void)|undefined;
  let phase:ReceiptRecoveryDiagnosticPhase='before_journal_read',sequence=0,sinkFailed=false;
  const emit=(next:ReceiptRecoveryDiagnosticPhase,lastCheckpoint:ReceiptRecoveryDiagnosticPhase|null=null)=>{
    if(!onDiagnostic||sinkFailed)return;
    phase=next;window.assertCurrent();diagnosticFence?.();
    const event=receiptRecoveryDiagnostic(target,next,++sequence,retained,observed,lastCheckpoint);
    try{
      const result:unknown=onDiagnostic(event);
      if(result!==undefined){
        if(utilTypes.isPromise(result)){try{void Promise.prototype.then.call(result,undefined,()=>{});}catch{/* A trusted sink must still fail closed. */}}
        throw new HostError('AUTH_REVOKED');
      }
    }catch(error){sinkFailed=true;throw error;}
    window.assertCurrent();diagnosticFence?.();
  };
  const abort=()=>{window.close();void connector?.close();void transport?.stop();};
  const stop=()=>{interrupted=true;abort();};
  for(const signal of ['SIGINT','SIGTERM','SIGHUP']as const)process.once(signal,stop);
  // In-flight peers may keep an idle timeout alive indefinitely. Poll the
  // immutable boundary while awaiting IPC/TLS, then actively close both I/Os.
  const monitor=setInterval(()=>{if(boundaryError!==undefined)return;try{window.assertCurrent();}catch(error){boundaryError=error;abort();}},50);
  try{
    window.assertCurrent();key=Buffer.from(readHostFile(config.integration_journal_key).toString('utf8').trim(),'base64');db=new Database(join(config.home,'journal.sqlite'),{fileMustExist:true});
    emit('before_journal_read');
    const journal=new IntegrationHostJournal(db,key),entry=journal.get(target.effectId),{command}=verifiedRetainedIntegrationEntry(entry,trust(config));
    if(command.operation!=='task.create'||command.connectionId!==target.connectionId||command.operationId!==target.operationId||command.payloadDigest!==target.payloadDigest||integrationDigest(command)!==target.commandDigest)throw new HostError('TARGET_CHANGED');
    const profile=config.integrations.find(p=>p.binding.connectionId===command.connectionId&&p.instance_id===command.octodeskInstanceId);
    if(!profile||profile.binding.tenantId!==command.tenantId||profile.binding.actorId!==command.actorId||profile.binding.deviceId!==command.deviceId||profile.binding.hostId!==command.hostId)throw new HostError('TARGET_CHANGED');
    const assertReceipt=(receipt:IntegrationHistoryReceipt|null)=>{
      if(!receipt)return;
      if(receipt.deliveryState==='rejected')throw receiptConflict('target_rejected');
      for(const key of ['taskId','runId']as const)if((receipt.deliveryState==='accepted'||receipt.nativeIds[key]!==null)&&receipt.nativeIds[key]!==target[key])throw receiptConflict(key==='taskId'?'target_task_changed':'target_run_changed');
    };
    const fence=()=>{
      window.assertCurrent();const current=journal.get(target.effectId);if(!current||integrationDigest(current.command)!==integrationDigest(command)||current.signedTicket!==entry!.signedTicket)throw new HostError('FENCE_STALE');
      return current;
    };
    const check=()=>{assertReceipt(fence().receipt);};
    if(onDiagnostic){retained=entry!.receipt;diagnosticFence=()=>{fence();};}
    emit('before_receipt_check');check();emit('retained_receipt_checked');connector=new OctoDeskIntegrationConnector(profile,Date.now,check);
    const queryOnly:IntegrationConnector={id:connector.id,binding:connector.binding,probe:async()=>{throw new HostError('AUTH_REVOKED');},prepare:async()=>{throw new HostError('AUTH_REVOKED');},events:async()=>{throw new HostError('AUTH_REVOKED');},snapshot:async()=>{throw new HostError('AUTH_REVOKED');},close:async()=>{await connector!.close();},queryOperation:async handle=>{check();if(integrationDigest(handle)!==integrationDigest(command))throw new HostError('TARGET_CHANGED');emit('before_native_query');const receipt=await connector!.queryOperation(handle);observed=receipt;emit('native_query_returned');check();assertReceipt(receipt);emit('native_target_check_passed');return receipt;}};
    const supervisor=new IntegrationHostSupervisor(journal,{tenantId:command.tenantId!,hostId:command.hostId,bootId:randomUUID(),now:Date.now,trustedKeys:trust(config).keys,revoked:()=>true,connector:()=>queryOnly});
    transport=new IntegrationHostTransport({...config.transport,hello:{...config.transport.hello,telemetry:false},key:readHostFile(config.transport.key).toString('utf8'),ca:readHostFile(config.transport.ca,false).toString('utf8'),cert:readHostFile(cert,false).toString('utf8')},supervisor,()=> '0',profile.schemaDigest);
    emit('before_initial_flush');let acknowledged=await transport.flushEffect(target.effectId,check);emit('after_initial_flush');const receipt=await supervisor.reconcile(target.effectId,check);check();emit('after_reconcile');emit('before_final_flush');acknowledged+=await transport.flushEffect(target.effectId,check);check();emit('completed');
    return{format:'anyvia.host.integration-receipt-recovery/1',effectId:target.effectId,operationId:target.operationId,state:receipt?'original_receipt_observed':'original_query_pending',deliveryState:receipt?.deliveryState??null,executionState:receipt?.executionState??null,billingFinal:receipt?.operationUsage.billingFinal??null,acknowledgedRows:acknowledged,unacknowledgedRows:journal.pending(target.effectId).length,unrelatedReceiptsTouched:0,nativeQueries:1,newExecutions:0};
  }catch(error){const checkpoint=phase;try{emit('failed',checkpoint);}catch{/* Diagnostic failure cannot replace the original business exception. */}if(boundaryError!==undefined)throw boundaryError;if(interrupted)return{format:'anyvia.host.integration-receipt-recovery/1',effectId:target.effectId,operationId:target.operationId,state:'interrupted_query_original_only',newExecutions:0};throw error;}
  finally{
    clearInterval(monitor);window.close();await connector?.close();await transport?.stop();db?.close();key?.fill(0);
    for(const signal of ['SIGINT','SIGTERM','SIGHUP']as const)process.removeListener(signal,stop);
    releaseWriter(fd,lock,identity);
  }
}
