import {assertPersonalIntegrationSchedules} from './personal-integration-schedule-schema.js';
import {assertPersonalIntegrationA2A} from './personal-integration-a2a-schema.js';
import {assertPersonalIntegrationOwnerControls} from './personal-integration-owner-control-schema.js';
import {assertPersonalMemoryOwnerIntentIndex} from './personal-memory-owner-intent-schema.js';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {assertPersonalIntegrationAuthIndex} from './personal-integration-auth-schema.js';
import {assertPersonalIntegrationPairingRecovery} from './personal-integration-pairing-recovery-schema.js';
import {assertPersonalIntegrationPairingIndex} from './personal-integration-pairing-schema.js';

export interface PersonalRecoveryMetadataEvent {sequence:number;node_id:string;object_id:string;object_revision:number;value_digest:string;created_at:number}
const reservedId=/^integration-(memory-(receiver|key|use|source|identity|owner-intent)|a2a-task|a2a-credential|a2a-proof|owner-control|owner-test|owner-test-goal|owner-test-definition|owner-test-successor|owner-test-successor-state|schedule|operation-auth|auth-credential|pairing-setup|pairing-recovery|renewal-request|connection):[a-f0-9]{64}$/;

/** An opaque, immutable replay fence in the ORIGINAL Personal transaction.
 * Receiver/key metadata is not permission authority and must not increment the
 * global permission epoch. The independent RA still anchors every revision. */
export function capturePersonalIntegrationMetadata(db:Database.Database,id:string,revision:number,value:unknown,time:number):void {
  if(!db.inTransaction||!reservedId.test(id)||!Number.isSafeInteger(revision)||revision<1||!Number.isSafeInteger(time)||time<0)throw new HostError('INVALID_REQUEST');
  const node=db.prepare('SELECT node_id,restore_quarantined FROM personal_vault WHERE singleton=1').get() as {node_id:string;restore_quarantined:number}|undefined;
  const object=db.prepare("SELECT revision FROM personal_objects WHERE id=? AND kind='integration' AND state='active'").get(id) as {revision:number}|undefined;
  const erasure=value as {format?:unknown;state?:unknown;response?:unknown}|null;
  const removalOnly=id.startsWith('integration-memory-use:')&&erasure?.format==='anyvia.personal.integration-memory-use/1'&&erasure.state==='revoked'&&erasure.response===null;
  if(!node||node.restore_quarantined!==0&&!removalOnly||object?.revision!==revision)throw new HostError('RESTORE_QUARANTINED');
  const previous=db.prepare('SELECT * FROM personal_recovery_metadata_events WHERE object_id=? ORDER BY object_revision DESC LIMIT 1').get(id) as PersonalRecoveryMetadataEvent|undefined;
  const digest=integrationDigest(value);
  if(previous?.object_revision===revision){if(previous.node_id!==node.node_id||previous.value_digest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');return;}
  if(revision!==(previous?.object_revision??0)+1)throw new HostError('FENCE_STALE');
  db.prepare('INSERT INTO personal_recovery_metadata_events(node_id,object_id,object_revision,value_digest,created_at) VALUES(?,?,?,?,?)').run(node.node_id,id,revision,digest,time);
}

export function assertPersonalIntegrationMetadata(db:Database.Database,id:string,revision:number,value:unknown):void {
  const event=db.prepare('SELECT * FROM personal_recovery_metadata_events WHERE object_id=? ORDER BY object_revision DESC LIMIT 1').get(id) as PersonalRecoveryMetadataEvent|undefined;
  if(!reservedId.test(id)||!event||event.object_revision!==revision||event.value_digest!==integrationDigest(value))throw new HostError('RESTORE_QUARANTINED');
}

/** Locked-vault recovery checks need no plaintext, receiver ID or model route. */
export function readPersonalIntegrationMetadata(db:Database.Database,nodeId:string):PersonalRecoveryMetadataEvent[] {
  assertPersonalIntegrationAuthIndex(db);
  assertPersonalIntegrationPairingIndex(db);
  assertPersonalIntegrationPairingRecovery(db);
  assertPersonalMemoryOwnerIntentIndex(db);
  assertPersonalIntegrationOwnerControls(db);
  assertPersonalIntegrationA2A(db);
  assertPersonalIntegrationSchedules(db);
  const versions=db.prepare('SELECT version FROM personal_integration_memory_use_version').all() as Array<{version:number}>;
  if(versions.length!==1||versions[0]?.version!==5)throw new HostError('RESTORE_QUARANTINED');
  const state=db.prepare('SELECT sequence FROM personal_recovery_metadata_state WHERE singleton=1').get() as {sequence:number}|undefined;
  const events=db.prepare('SELECT * FROM personal_recovery_metadata_events ORDER BY sequence').all() as PersonalRecoveryMetadataEvent[];
  if(!state||state.sequence!==(events.at(-1)?.sequence??0))throw new HostError('RESTORE_QUARANTINED');
  const latest=new Map<string,PersonalRecoveryMetadataEvent>();
  for(const [index,event]of events.entries()){
    const previous=latest.get(event.object_id);
    if(event.sequence!==index+1||!reservedId.test(event.object_id)||event.node_id!==nodeId||event.object_revision!==(previous?.object_revision??0)+1||!Number.isSafeInteger(event.created_at)||event.created_at<0||!/^sha256:[a-f0-9]{64}$/.test(event.value_digest))throw new HostError('RESTORE_QUARANTINED');
    latest.set(event.object_id,event);
  }
  const objects=db.prepare("SELECT id,kind,revision,state FROM personal_objects WHERE kind='integration' AND (id GLOB 'integration-schedule:*' OR id GLOB 'integration-a2a-task:*' OR id GLOB 'integration-a2a-credential:*' OR id GLOB 'integration-a2a-proof:*' OR id GLOB 'integration-owner-control:*' OR id GLOB 'integration-owner-test:*' OR id GLOB 'integration-owner-test-goal:*' OR id GLOB 'integration-owner-test-definition:*' OR id GLOB 'integration-owner-test-successor:*' OR id GLOB 'integration-owner-test-successor-state:*' OR id GLOB 'integration-memory-owner-intent:*' OR id GLOB 'integration-memory-receiver:*' OR id GLOB 'integration-memory-key:*' OR id GLOB 'integration-memory-use:*' OR id GLOB 'integration-memory-source:*' OR id GLOB 'integration-memory-identity:*' OR id GLOB 'integration-operation-auth:*' OR id GLOB 'integration-auth-credential:*' OR id GLOB 'integration-pairing-setup:*' OR id GLOB 'integration-pairing-recovery:*' OR id GLOB 'integration-renewal-request:*') OR id GLOB 'integration-connection:*' ORDER BY id").all() as Array<{id:string;kind:string;revision:number;state:string}>;
  if(objects.length!==latest.size||objects.some(row=>row.kind!=='integration'||row.state!=='active'||latest.get(row.id)?.object_revision!==row.revision))throw new HostError('RESTORE_QUARANTINED');
  const uses=db.prepare('SELECT object_id,revision FROM personal_integration_memory_uses ORDER BY object_id').all() as Array<{object_id:string;revision:number}>;
  const useObjects=objects.filter(row=>row.id.startsWith('integration-memory-use:'));
  if(uses.length!==useObjects.length||uses.some((row,index)=>row.object_id!==useObjects[index]!.id||row.revision!==useObjects[index]!.revision))throw new HostError('RESTORE_QUARANTINED');
  return events;
}
