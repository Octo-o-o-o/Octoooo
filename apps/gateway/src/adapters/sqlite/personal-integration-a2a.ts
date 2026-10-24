import {types} from 'node:util';
import {a2aScopeIdentity,assertA2AClientScope} from '../../modules/personal/application/integration-a2a-scope.js';
import type Database from 'better-sqlite3';
import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import type {IntegrationA2ARepository,IntegrationA2APrincipal,A2ATaskRecord} from '../../modules/personal/ports/integration-a2a.js';
import type {PersonalVault} from './personal-vault.js';
import {assertPersonalIntegrationA2A} from './personal-integration-a2a-schema.js';
type Identity=ReturnType<typeof a2aScopeIdentity>;
interface Envelope {format:'anyvia.original.a2a-task/2';identity:Identity;record:A2ATaskRecord}
interface Index {id:string;node_id:string;tenant_id:string;actor_id:string;device_id:string;connection_id:string;scope_digest:string;object_id:string;revision:number}
const identity=a2aScopeIdentity;
const objectId=(i:Identity,id:string)=>'integration-a2a-task:'+integrationDigest([i,id]).slice(7);
/** Original encrypted projection and Recovery journal, never an executor.
 * Full ciphertext/index/Recovery coverage is verified before scope filtering. */
export class PersonalIntegrationA2A implements IntegrationA2ARepository{
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault){if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationA2A(db);}
 transact<T>(p:IntegrationA2APrincipal,write:(records:Map<string,A2ATaskRecord>)=>T):T{
  if(types.isAsyncFunction(write))throw new HostError('INVALID_REQUEST');
  return this.vault.withObservedTime(()=>this.db.transaction(()=>{
   this.vault.assertOwnerWriteBoundary(p.actor.ownerBoundary);assertPersonalIntegrationA2A(this.db);
   const expected=identity(p),key=integrationDigest(expected),rows=this.db.prepare('SELECT * FROM personal_integration_a2a_tasks_v2 ORDER BY id LIMIT 5001').all() as Index[];
   if(rows.length>5000)throw new HostError('CAPACITY_EXHAUSTED');
   const values=new Map<string,A2ATaskRecord>(),prior=new Map<string,{digest:string;revision:number}>();
   for(const row of rows){
    const item=this.vault.readServiceObject<Envelope>('integration',row.object_id),v=item?.value;
    if(!item||!v||v.format!=='anyvia.original.a2a-task/2'||!v.identity||!v.record||row.object_id!==objectId(v.identity,row.id)||v.record.task.id!==row.id||item.revision!==row.revision||v.record.revision!==row.revision||v.identity.nodeId!==row.node_id||v.identity.tenantId!==row.tenant_id||v.identity.actorId!==row.actor_id||v.identity.deviceId!==row.device_id||v.identity.connectionId!==row.connection_id)throw new HostError('RESTORE_QUARANTINED');
    try{assertA2AClientScope(v.identity.client);}catch{throw new HostError('RESTORE_QUARANTINED');}
    if(row.scope_digest!==integrationDigest(v.identity)||v.record.scopeDigest!==row.scope_digest)throw new HostError('RESTORE_QUARANTINED');
    this.vault.assertIntegrationMemoryMetadata(row.object_id,item.revision,v);
    for(const operation of v.record.operations){if(operation.draft.connectionId!==v.identity.connectionId||operation.draft.workspaceId!==v.identity.workspace?.id||Object.hasOwn(operation.draft.payload,'target')&&integrationDigest((operation.draft.payload as {target:unknown}).target)!==integrationDigest(v.identity.workspace)||!['prepared','attempted','observed'].includes(operation.admission))throw new HostError('RESTORE_QUARANTINED');if(operation.receipt){const receipt=decodeIntegrationHistoryReceipt(operation.receipt);if(receipt.connectionId!==v.identity.connectionId||receipt.tenantId!==v.identity.tenantId||receipt.actorId!==v.identity.actorId||receipt.operationId!==operation.draft.operationId||receipt.operation!==operation.draft.operation)throw new HostError('RESTORE_QUARANTINED');}}
    if(integrationDigest(v.identity)!==key)continue;
    values.set(row.id,structuredClone(v.record));prior.set(row.id,{digest:integrationDigest(v.record),revision:row.revision});
   }
   const result=write(values);
   if(result!==null&&(typeof result==='object'||typeof result==='function')&&typeof (result as {then?:unknown}).then==='function'){void Promise.resolve(result).catch(()=>{});throw new HostError('INVALID_REQUEST');}
   if(rows.length-prior.size+values.size>5000)throw new HostError('CAPACITY_EXHAUSTED');
   for(const id of prior.keys())if(!values.has(id))throw new HostError('REPLAY_WINDOW_EXPIRED');
   for(const [id,record]of values){
    identifier(id);if(record.scopeDigest!==key||!record.operations.length||record.operations.some(o=>o.draft.connectionId!==expected.connectionId||o.draft.workspaceId!==expected.workspace.id||Object.hasOwn(o.draft.payload,'target')&&integrationDigest((o.draft.payload as {target:unknown}).target)!==integrationDigest(expected.workspace)))throw new HostError('AUTH_REVOKED');if(record.task.id!==id)throw new HostError('IDEMPOTENCY_CONFLICT');
    const old=prior.get(id);if(old?.digest===integrationDigest(record))continue;
    if(record.revision!==(old?.revision??0)+1)throw new HostError('FENCE_STALE');
    if(rows.some(r=>r.id===id)&&!old)throw new HostError('IDEMPOTENCY_CONFLICT');
    const object=objectId(expected,id),envelope:Envelope={format:'anyvia.original.a2a-task/2',identity:expected,record};
    this.vault.writeServiceObject('integration',object,record.revision,envelope);
    this.vault.recordIntegrationMemoryMetadata(object,p.actor.ownerBoundary);
    if(old){if(this.db.prepare('UPDATE personal_integration_a2a_tasks_v2 SET revision=? WHERE id=? AND revision=?').run(record.revision,id,old.revision).changes!==1)throw new HostError('FENCE_STALE');}
    else this.db.prepare('INSERT INTO personal_integration_a2a_tasks_v2 VALUES(?,?,?,?,?,?,?,?,?)').run(id,expected.nodeId,expected.tenantId,expected.actorId,expected.deviceId,expected.connectionId,key,object,record.revision);
   }
   return result;
  }).immediate());
 }
}
