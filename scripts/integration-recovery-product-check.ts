import {createPrivateKey,randomBytes,createHash,randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {RemoteRecoveryAnchor} from '../apps/gateway/src/adapters/host-transport/remote-recovery.js';
import {PersonalExecutionRecovery,PersonalRecoveryHeadMismatch} from '../apps/gateway/src/gateway/personal-execution-recovery.js';
import {SqliteExecutionDatabase} from '../apps/gateway/src/adapters/sqlite/execution.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalRecordInput} from '@anyvia/contracts/types';
import type {StoredEntity} from '../apps/gateway/src/modules/execution/ports/database.js';
import {ensurePrivateDirectory,ensurePrivateSqlite,existingSqliteSidecarIdentities,finalizePrivateSqlite,readPrivateFileSync,readPrivateFileSnapshotSync,readRegularFileBuffer,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {recoveryPublicFingerprint,parseRecoveryBundle,recoveryDigest} from '../apps/gateway/src/recovery-authority/pairing.js';

const [root,mode,publicBundle,authorityFingerprint]=process.argv.slice(2);
const fileDigest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
if(!root||!isAbsolute(root)||!['prepare','connect','status','rotate','old-credential','source-restriction','restore-check','metadata-restriction','metadata-restore-check','expect-authority-offline'].includes(mode??'')||publicBundle!==undefined&&!isAbsolute(publicBundle))throw Error('Expected an isolated absolute private home and a recovery check mode; connect also requires an absolute public approved bundle');
if(mode!=='prepare'&&(!existsSync(join(root,'personal.sqlite'))||!existsSync(join(root,'execution','installation.json'))))throw Error('An existing isolated installation is required; only prepare may create one');
ensurePrivateDirectory(root);
const phrasePath=join(root,'fixture-recovery-phrase');if(!existsSync(phrasePath))writePrivateFileExclusive(phrasePath,randomBytes(32).toString('base64url'));
const personalPath=join(root,'personal.sqlite');ensurePrivateSqlite(personalPath);const before=existingSqliteSidecarIdentities(personalPath),db=new Database(personalPath),vault=new PersonalVault(db);finalizePrivateSqlite(personalPath,before);
let execution:PersonalExecutionRuntime|undefined;
try{
  const phrase=readPrivateFileSync(phrasePath);if(!vault.status().initialized)await vault.initialize(phrase);else await vault.unlock(phrase);
  execution=await PersonalExecutionRuntime.open(join(root,'execution'),'http://localhost:18787',db,vault,new PersonalDispatch(db,vault),()=> 'isolated-integration-recovery-check');
  const statePath=join(root,'first-request-id');
  if(mode==='prepare'||mode==='rotate'){
    const request=await execution.recovery.request();const path=join(root,request.fileName);writePrivateFileExclusive(path,request.content);if(!existsSync(statePath))writePrivateFileExclusive(statePath,request.requestId);
    console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',mode,publicRequestFile:path,requestId:request.requestId,expiresAt:request.expiresAt,privateKeyTransferred:false,ownerBff:'NOT_RUN',physicalUv:'NOT_RUN'}));
  }else if(mode==='connect'){
    if(!publicBundle||!authorityFingerprint||!/^[a-f0-9]{64}$/.test(authorityFingerprint))throw Error('Approved public bundle and independently verified authority fingerprint required');
    const raw=JSON.parse(readRegularFileBuffer(publicBundle).toString('utf8')),fingerprint=authorityFingerprint,bundle=parseRecoveryBundle(raw,fingerprint);
    // This is an explicit internal conformance harness. It does not manufacture
    // a browser session or claim Owner/physical UV authentication.
    await execution.recovery.connect(bundle,fingerprint);await execution.recovery.assertFresh();
    console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,requestId:bundle.request.requestId,recovery:await execution.recovery.status(),repeatedExactConnect:'next invocation',ownerBff:'NOT_RUN',physicalUv:'NOT_RUN',modelCalls:0,soakElapsedMs:0}));
  }else if(mode==='old-credential'){
    await execution.recovery.assertFresh();
    const id=readPrivateFileSync(statePath),directory=join(root,'execution','recovery','requests',id),raw=JSON.parse(readPrivateFileSync(join(directory,'bundle.json'))),bundle=parseRecoveryBundle(raw,recoveryPublicFingerprint(String(raw.authorityPublicKey)));
    const key=readPrivateFileSync(join(directory,'client.key'));createPrivateKey(key);
    const anchor=new RemoteRecoveryAnchor({kind:'https_authority',endpoint:bundle.endpoint,key:join(directory,'client.key'),cert:join(directory,'client.pem'),ca:join(directory,'ca.pem'),authority_key:join(directory,'authority.pub')});
    let rejected=false;try{await anchor.read(execution.identity.tenant);}catch(error){rejected=error instanceof HostError&&error.code==='AUTH_REVOKED';}finally{anchor.close();}
    if(!rejected)throw Error('Previous recovery credential remains usable');
    await execution.recovery.assertFresh();
    console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,previousCredentialRejected:true,modelCalls:0,soakElapsedMs:0}));
  }else if(mode==='source-restriction'){
    await execution.recovery.assertFresh();const probe=join(root,'source-probe');ensurePrivateDirectory(probe);
    const intentPath=join(probe,'intent.json'),recordPath=join(probe,'record-id');
    const target={nodeId:vault.status().nodeId,ownerId:vault.status().ownerId,spaceId:'unified'},inputFor=(eventId:string):PersonalRecordInput=>({spaceId:'unified',caseId:null,kind:'fact',semanticKey:'PUBLIC-recovery-probe',text:'PUBLIC deterministic Anyvia recovery propagation probe',purposes:['delivery'],validUntil:null,source:{namespace:'PUBLIC-recovery-source-probe',eventId,revision:1,actor:'owner',derivedFrom:[]}});
    if(!existsSync(intentPath)){const input=inputFor(randomBytes(24).toString('base64url'));writePrivateFileExclusive(intentPath,JSON.stringify({format:'anyvia.recovery.source-probe/2',operationId:input.source.eventId,target,input,payloadDigest:recoveryDigest(input)})+'\n');}
    const intent=JSON.parse(readPrivateFileSync(intentPath)) as {format:string;operationId:string;target:typeof target;input:PersonalRecordInput;payloadDigest:string};
    if(intent.format!=='anyvia.recovery.source-probe/2'||!/^[A-Za-z0-9_-]{32}$/.test(intent.operationId)||recoveryDigest(intent.target)!==recoveryDigest(target)||recoveryDigest(intent.input)!==intent.payloadDigest||intent.payloadDigest!==recoveryDigest(inputFor(intent.operationId)))throw Error('Source probe identity or canonical payload changed');
    const personalBackup=join(probe,'before-personal.sqlite'),executionBackup=join(probe,'before-execution.sqlite'),snapshotManifest=join(probe,'snapshots.json');
    if(!existsSync(personalBackup)&&!existsSync(executionBackup)&&!existsSync(snapshotManifest)){
      const personalBytes=db.serialize(),executionBytes=execution.database.db.serialize();writePrivateFileExclusive(personalBackup,personalBytes);writePrivateFileExclusive(executionBackup,executionBytes);writePrivateFileExclusive(snapshotManifest,JSON.stringify({format:'anyvia.recovery.probe-snapshots/1',personalSha256:fileDigest(personalBytes),executionSha256:fileDigest(executionBytes)})+'\n');
    }else if(!existsSync(personalBackup)||!existsSync(executionBackup)||!existsSync(snapshotManifest))throw Error('Partial source probe snapshot requires inspection; no new source operation started');
    const snapshots=JSON.parse(readPrivateFileSync(snapshotManifest)) as {format:string;personalSha256:string;executionSha256:string};
    if(snapshots.format!=='anyvia.recovery.probe-snapshots/1'||fileDigest(readPrivateFileSnapshotSync(personalBackup).content)!==snapshots.personalSha256||fileDigest(readPrivateFileSnapshotSync(executionBackup).content)!==snapshots.executionSha256)throw Error('Source probe snapshots changed');
    if(!existsSync(recordPath)){
      const r=vault.saveRecord(intent.input);writePrivateFileExclusive(recordPath,r.id);
    }
    const id=readPrivateFileSync(recordPath),row=db.prepare("SELECT state,revision FROM personal_objects WHERE id=? AND kind='record' AND space_id=?").get(id,intent.input.spaceId) as {state:string;revision:number}|undefined;
    if(!row)throw Error('Original source record outcome is unknown; do not replace the source event ID');
    if(row.state!=='deleted'){
      const r=vault.records(intent.input.spaceId,'',true).find(r=>r.id===id);
      if(!r||r.text!==intent.input.text||r.source.eventId!==intent.operationId||r.source.namespace!==intent.input.source.namespace)throw Error('Original source record changed; probe will not overwrite it');
      vault.deleteRecord(intent.input.spaceId,id,row.revision);
    }
    await execution.recovery.assertFresh();console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,originalRecordId:id,originalRestrictionSequence:vault.status().restrictionSequence,recovery:await execution.recovery.status(),originalBusinessFileDeleted:false,ownerBff:'NOT_RUN',physicalUv:'NOT_RUN',modelCalls:0,soakElapsedMs:0}));
  }else if(mode==='metadata-restriction'){
    await execution.recovery.assertFresh();const probe=join(root,'metadata-probe');ensurePrivateDirectory(probe);
    const intentPath=join(probe,'intent.json');
    if(!existsSync(intentPath))writePrivateFileExclusive(intentPath,JSON.stringify({format:'anyvia.recovery.metadata-probe/1',operationId:randomUUID(),sourceNodeId:vault.status().nodeId})+'\n');
    const intent=JSON.parse(readPrivateFileSync(intentPath)) as {format:string;operationId:string;sourceNodeId:string};
    if(intent.format!=='anyvia.recovery.metadata-probe/1'||intent.sourceNodeId!==vault.status().nodeId||!/^[-a-f0-9]{36}$/.test(intent.operationId))throw Error('Metadata probe original identity changed');
    const id='integration-memory-key:'+integrationDigest(intent).slice(7),object=()=>vault.readServiceObject<{format:string;operationId:string;state:'active'|'revoked'}>('integration',id),boundary=()=>{const s=vault.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
    const originalBoundary=boundary(),write=(revision:number,state:'active'|'revoked')=>vault.withObservedTime(()=>db.transaction(()=>{vault.writeServiceObject('integration',id,revision,{format:intent.format,operationId:intent.operationId,state});vault.recordIntegrationMemoryMetadata(id,originalBoundary);}).immediate());
    let current=object();if(!current){write(1,'active');current=object();}
    if(!current||current.value.format!==intent.format||current.value.operationId!==intent.operationId||!['active','revoked'].includes(current.value.state))throw Error('Metadata probe will not replace another object');
    await execution.recovery.assertFresh();const snapshots=join(probe,'snapshots.json');
    if(!existsSync(snapshots)){
      if(current.revision!==1||current.value.state!=='active')throw Error('Original pre-revocation snapshots missing');
      const personalBytes=db.serialize(),executionBytes=execution.database.db.serialize();
      writePrivateFileExclusive(join(probe,'before-personal.sqlite'),personalBytes);writePrivateFileExclusive(join(probe,'before-execution.sqlite'),executionBytes);
      writePrivateFileExclusive(snapshots,JSON.stringify({format:'anyvia.recovery.probe-snapshots/1',personalSha256:fileDigest(personalBytes),executionSha256:fileDigest(executionBytes)})+'\n');writePrivateFileExclusive(join(probe,'record-id'),id);
    }
    if(current.value.state==='active'){if(current.revision!==1)throw Error('Metadata active revision changed');write(2,'revoked');}
    else if(current.revision!==2)throw Error('Metadata revoked revision changed');
    if(recoveryDigest(boundary())!==recoveryDigest(originalBoundary))throw Error('Metadata changed original permission authority');
    await execution.recovery.assertFresh();console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,operationId:intent.operationId,permissionBoundaryUnchanged:true,metadataRevision:object()!.revision,metadataKind:'SYNTHETIC_METADATA_ONLY_NOT_NATIVE_KEY_REGISTRATION',recovery:await execution.recovery.status(),ownerBff:'NOT_RUN',physicalUv:'NOT_RUN',modelCalls:0,soakElapsedMs:0}));
  }else if(mode==='expect-authority-offline'){
    const status=await execution.recovery.status();if(status.state!=='unavailable')throw Error('Expected the explicitly stopped managed authority, not a signature/credential rejection');
    let closed=false;try{await execution.recovery.assertFresh();}catch(error){closed=error instanceof HostError&&error.code==='RESTORE_QUARANTINED';}
    if(!closed)throw Error('Unavailable authority did not close fresh admission');
    console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,authorityUnavailable:true,freshAdmissionClosed:true,currentWatermarkNotClaimed:true,ownerBff:'NOT_RUN',physicalUv:'NOT_RUN',modelCalls:0,soakElapsedMs:0}));
  }else if(mode==='restore-check'||mode==='metadata-restore-check'){
    const metadata=mode==='metadata-restore-check';
    console.log(JSON.stringify({format:'anyvia.recovery.product-phase/1',mode,phase:'initial-fresh-head',at:Date.now(),modelCalls:0,soakElapsedMs:0}));
    await execution.recovery.assertFresh();const probe=join(root,metadata?'metadata-probe':'source-probe'),attempt=join(probe,'restore-'+randomBytes(12).toString('hex'));ensurePrivateDirectory(attempt);
    const snapshots=JSON.parse(readPrivateFileSync(join(probe,'snapshots.json'))) as {format:string;personalSha256:string;executionSha256:string},personalBytes=readPrivateFileSnapshotSync(join(probe,'before-personal.sqlite')).content,executionBytes=readPrivateFileSnapshotSync(join(probe,'before-execution.sqlite')).content;
    if(snapshots.format!=='anyvia.recovery.probe-snapshots/1'||fileDigest(personalBytes)!==snapshots.personalSha256||fileDigest(executionBytes)!==snapshots.executionSha256)throw Error('Original source probe snapshots changed');
    const oldPersonalPath=join(attempt,'personal.sqlite'),oldExecutionPath=join(attempt,'execution.sqlite');writePrivateFileExclusive(oldPersonalPath,personalBytes);
    // SQLite snapshots are bytes, never text. Read with the same private-file
    // identity/ACL checks while preserving their exact binary representation.
    const oldPersonal=new Database(oldPersonalPath);let oldExecution:SqliteExecutionDatabase|undefined,oldExecutionRaw:Database.Database|undefined,oldRecovery:PersonalExecutionRecovery|undefined;
    try{
      writePrivateFileExclusive(oldExecutionPath,executionBytes);oldExecutionRaw=new Database(oldExecutionPath);
      const oldExecutionVersion=(oldExecutionRaw.prepare('SELECT version FROM collaboration_schema_version').get() as {version:number}).version;
      // Run the real versioned migration only on this throwaway copy. A v2
      // database cannot be passed to a v4 adapter by suppressing its guard.
      oldExecution=new SqliteExecutionDatabase(oldExecutionRaw,{migrate:true,wallClock:Date.now});
      const old=oldPersonal.prepare('SELECT restriction_sequence FROM personal_vault WHERE singleton=1').get() as {restriction_sequence:number};if(!metadata&&old.restriction_sequence>=vault.status().restrictionSequence)throw Error('No older source restriction snapshot to test');
      const oldMetadataSequence=metadata?(oldPersonal.prepare('SELECT sequence FROM personal_recovery_metadata_state WHERE singleton=1').get() as {sequence:number}).sequence:null,currentMetadataSequence=metadata?(db.prepare('SELECT sequence FROM personal_recovery_metadata_state WHERE singleton=1').get() as {sequence:number}).sequence:null;
      if(metadata&&oldMetadataSequence!>=currentMetadataSequence!)throw Error('No older metadata snapshot to test');
      const scope={tenant:execution.identity.tenant,actor:'source-restore-check',device:null,service:true,recoveryAuthorization:true,observedAt:Date.now(),requestId:randomUUID()},tenantRead={readOnly:true,reads:[{name:'tenant',table:'tenants' as const,where:{id:execution.identity.tenant}}],apply:(rows:ReadonlyMap<string,StoredEntity[]>)=>({result:rows.get('tenant')![0]!,writes:[]})};
      const currentTenant=await execution.database.transact(scope,tenantRead),oldTenant=await oldExecution.transact(scope,tenantRead);
      if(currentTenant.recovery_request_id!==oldTenant.recovery_request_id)throw Error('Recovery credential changed since snapshots; this cannot attest a source rollback');
      const phase=(name:string)=>console.log(JSON.stringify({format:'anyvia.recovery.product-phase/1',mode,phase:name,at:Date.now(),modelCalls:0,soakElapsedMs:0}));
      phase('current-signed-history-read');
      const currentPage=await execution.recovery.read(execution.identity.tenant),recordId=readPrivateFileSync(join(probe,'record-id')),restriction=metadata?db.prepare('SELECT * FROM personal_recovery_metadata_events WHERE object_id=? ORDER BY sequence DESC LIMIT 1').get(recordId) as {sequence:number}|undefined:db.prepare("SELECT sequence,kind,object_id,authority_epoch,created_at FROM personal_restrictions WHERE kind='record.deleted' AND object_id=? ORDER BY sequence DESC LIMIT 1").get(recordId) as {sequence:number}|undefined;
      phase('current-signed-history-verified');
      if(!currentPage.complete||!restriction)throw Error('Current signed source history is unavailable');
      const originalRecord=currentPage.records.find(record=>record.id===(metadata?'personal-source-metadata:':'personal-source-restriction:')+restriction.sequence),expectedDigest=metadata?(originalRecord?.value as {eventDigest?:string})?.eventDigest:(originalRecord?.value as {restrictionDigest?:string})?.restrictionDigest;
      if(!originalRecord||expectedDigest!==integrationDigest(restriction))throw Error('Current signed history does not contain this exact original source restriction');
      // Only the throwaway copied restore candidate is migrated. The pinned
      // original backup bytes/files remain unchanged and never become live DBs.
      migratePersonalRecoverySource(oldPersonal);
      const oldSource=new SqlitePersonalRecoverySource(oldPersonal);let sourceRejected=false;try{oldSource.assertPrepared(originalRecord.id,originalRecord.value);}catch(error){sourceRejected=error instanceof HostError&&error.code==='AUTH_REVOKED';}if(!sourceRejected)throw Error('Old original source accepted the exact new signed restriction');
      oldRecovery=new PersonalExecutionRecovery(join(root,'execution'),execution.identity,oldExecution,createPrivateKey(readPrivateFileSync(join(root,'execution','ticket.key'))),Date.now,oldSource);
      phase('old-copy-head-read');
      let rejected=false;try{await oldRecovery.assertFresh();}catch(error){rejected=error instanceof PersonalRecoveryHeadMismatch;}if(!rejected)throw Error('Older business snapshots did not hit the explicit signed-head mismatch fence');
      phase('old-copy-head-mismatch-verified');
      await execution.recovery.assertFresh();console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,sourceKind:metadata?'technical_metadata':'personal_restriction',previousRestrictionSequence:old.restriction_sequence,currentRestrictionSequence:vault.status().restrictionSequence,previousMetadataSequence:oldMetadataSequence,currentMetadataSequence,previousExecutionSchema:oldExecutionVersion,migratedCopyExecutionSchema:(oldExecutionRaw.prepare('SELECT version FROM collaboration_schema_version').get() as {version:number}).version,sourceSchema:(oldPersonal.prepare('SELECT max(version) version FROM personal_recovery_source_versions').get() as {version:number}).version,exactSourceRestrictionRejected:true,rejection:'RESTORE_QUARANTINED:head_mismatch',recovery:await execution.recovery.status(),ownerBff:'NOT_RUN',physicalUv:'NOT_RUN',modelCalls:0,soakElapsedMs:0}));
    }finally{oldRecovery?.close();await oldExecution?.close();if(oldExecutionRaw?.open)oldExecutionRaw.close();oldPersonal.close();}
  }else{
    await execution.recovery.assertFresh();console.log(JSON.stringify({format:'anyvia.recovery.product-check/1',status:'PASS',mode,recovery:await execution.recovery.status(),ownerBff:'NOT_RUN',physicalUv:'NOT_RUN',modelCalls:0,soakElapsedMs:0}));
  }
}finally{await execution?.close();vault.dispose();db.close();}
