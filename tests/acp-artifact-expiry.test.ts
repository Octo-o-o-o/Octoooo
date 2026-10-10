import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test,expect} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalAcpInvocations} from '../apps/gateway/src/adapters/sqlite/personal-acp-invocations.js';
import {PersonalAcpArtifacts} from '../apps/gateway/src/adapters/sqlite/personal-acp-artifacts.js';
import {PersonalArtifacts} from '../apps/gateway/src/adapters/sqlite/personal-artifacts.js';
import {PersonalAttachments} from '../apps/gateway/src/adapters/sqlite/personal-attachments.js';
import type {AcpExecutionBinding} from '../apps/gateway/src/modules/shared/acp-invocation-types.js';
import type {TrustedConnectionProfile} from '../apps/gateway/src/modules/shared/connection-types.js';
async function fixture(){
 const root=mkdtempSync(join(tmpdir(),'anyvia-acp-expiry-')),db=new Database(join(root,'state.sqlite'));let now=Date.now(),runtimeAvailable=true,sends=0,bindingReads=0;const start=now,vault=new PersonalVault(db,()=>now);await vault.initialize('synthetic-expiry-recovery-phrase');
 const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},profile:TrustedConnectionProfile={id:'synthetic-acp',provider:'grok-build-acp',hostId:'synthetic-host',mode:'local_personal',experimental:true,binaryVersion:'synthetic',binarySHA256:null,schemaDigest:'a'.repeat(64)};
 const connections=new PersonalConnections(db,vault,{profiles:()=>[profile],profile:()=>profile,diagnose:async()=>{throw Error('No vendor account in this fixture');},observe:()=>({state:'stopped',credentials:'ephemeral'}),stop:async()=>{}}),connection=connections.create({clientId:randomUUID(),spaceId:'unified',profileId:profile.id,label:'Synthetic persisted source'},expected),cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'ACP durable source',expectations:[],hardConstraints:[]},'owner',expected),dispatch=new PersonalDispatch(db,vault,()=>now);
 const binding:AcpExecutionBinding={protocol:'acp-v1',connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId,instanceEpoch:'synthetic-runtime',nativeSessionId:'synthetic-native-session',profileDigest:'synthetic-only',policy:{evidenceId:'synthetic-only',expiresAt:start+300000,readOnly:true,networkDisabled:true,builtInToolsDisabled:true}};let checkpoint:{priorInvocationId:string;outputDigest:string}|null=null;
 const invocations=new PersonalAcpInvocations(db,vault,dispatch,{binding(){bindingReads++;if(!runtimeAvailable)throw Error('Native runtime stopped');return structuredClone(binding);},continuation(){if(!runtimeAvailable)throw Error('Native runtime stopped');return checkpoint;},begin(_b,id){expect(dispatch.inspect(id).state).toBe('unknown');sends++;},inspect(){return null;}}),runtime=new PersonalAcpArtifacts(connections,invocations),attachments=new PersonalAttachments(db,vault,join(root,'attachments')),artifacts=new PersonalArtifacts(db,vault,attachments,cases,runtime);
 const input={clientId:randomUUID(),spaceId:'unified',caseId:c.id,caseRevision:c.revision,connectionId:connection.id,nativeSessionId:binding.nativeSessionId,prompt:'A bounded public fixture',expected},p=invocations.preview(input);invocations.enqueue('unified',p.id,p.previewDigest,expected);invocations.deliver('unified',p.id,expected);const reply='Complete original reply survives its execution lease.';const completed=invocations.recordObservation('unified',p.id,{state:'terminal',stopReason:'end_turn',remoteAcceptance:'unknown'},reply,false);checkpoint={priorInvocationId:p.id,outputDigest:completed.output!.sha256};
 return {db,root,vault,cases,c,connections,connection,dispatch,invocations,runtime,artifacts,expected,p,input,reply,advance:(elapsed:number)=>{now=start+elapsed;},stopRuntime:()=>{runtimeAvailable=false;},sends:()=>sends,bindingReads:()=>bindingReads,async close(){await attachments.dispose();connections.dispose();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}};
}
test('UPGRADE.T06.918 SQLite completed ACP reply remains importable after preview and native lease expire without reviving execution authority',async()=>{
 const f=await fixture(),signal=new AbortController().signal;try{
  const listing=f.connections.list('unified');expect(listing.connections[0]!.connection.diagnostic?.evidence).toEqual([expect.objectContaining({operation:'acp_saved_roundtrip',state:'passed'})]);const metadata=JSON.stringify([listing,f.connections.profiles(f.expected)]);for(const secret of [f.reply,f.input.prompt,'synthetic-native-session','synthetic-runtime'])expect(metadata).not.toContain(secret);expect(f.connections.get('unified',f.connection.id).diagnostic).toBeNull();
  f.advance(120001);const reads=f.bindingReads(),outputs=await f.artifacts.outputs('unified',f.c.id,signal);expect(outputs).toHaveLength(1);expect(f.bindingReads()).toBe(reads);
  const saved=await f.artifacts.importAgent({spaceId:'unified',caseId:f.c.id,outputId:outputs[0]!.outputId,artifactId:randomUUID(),versionId:randomUUID(),title:'Imported complete ACP reply',expectedRevision:0,parentVersionId:null},f.expected,signal);expect(saved.version.sha256).toBe(outputs[0]!.sha256);
  const request={spaceId:'unified',artifactId:saved.artifact.id,versionId:saved.version.id,sha256:saved.version.sha256,requestId:randomUUID(),instruction:'Shorten this saved text'};
  const draft=await f.artifacts.requestRevision(request,f.expected,signal);expect(draft.state).toBe('draft');expect(draft.dispatchId).not.toBe(f.p.id);const record=f.invocations.get('unified',draft.dispatchId,f.expected);expect(record.consentDigest).toBeNull();expect(record.expiresAt).toBeGreaterThan(f.p.expiresAt);expect(f.sends()).toBe(1);expect(f.db.prepare('SELECT id FROM personal_dispatches WHERE id=?').get(draft.dispatchId)).toBeUndefined();
  expect(()=>f.invocations.enqueue('unified',f.p.id,f.p.previewDigest,f.expected)).toThrow();expect(()=>f.invocations.preview(f.input)).toThrow();expect(()=>f.invocations.observe('unified',f.p.id,f.expected)).toThrow('expired');expect(f.invocations.deliver('unified',f.p.id,f.expected).state).toBe('acknowledged');expect(f.sends()).toBe(1);
  f.advance(300001);f.stopRuntime();expect(f.connections.list('unified').connections[0]!.connection.diagnostic?.evidence[0]?.operation).toBe('acp_saved_roundtrip');const before=f.bindingReads();expect(await f.artifacts.outputs('unified',f.c.id,signal)).toHaveLength(1);const read=await f.runtime.read({spaceId:'unified',caseId:f.c.id,outputId:outputs[0]!.outputId},signal),chunks:Buffer[]=[];for await(const part of read.body)chunks.push(Buffer.from(part));expect(Buffer.concat(chunks).toString()).toBe(f.reply);expect(f.bindingReads()).toBe(before);
  await f.artifacts.importAgent({spaceId:'unified',caseId:f.c.id,outputId:outputs[0]!.outputId,artifactId:randomUUID(),versionId:randomUUID(),title:'Imported after native stop',expectedRevision:0,parentVersionId:null},f.expected,signal);
  await expect(f.artifacts.requestRevision({...request,requestId:randomUUID()},f.expected,signal)).rejects.toThrow('runtime stopped');expect(()=>f.invocations.enqueue('unified',record.id,record.previewDigest,f.expected)).toThrow();expect(f.sends()).toBe(1);
  expect(JSON.stringify(f.db.prepare('SELECT * FROM personal_objects').all())).not.toContain(f.reply);
 }finally{await f.close();}
});
test('UPGRADE.T06.919 saved ACP artifact reads still reject quarantine, case erasure, connection pause and owner boundary changes after expiry',async()=>{
 for(const mode of ['connection-quarantine','invocation-quarantine','restored','case-delete','pause','lock']){const f=await fixture(),signal=new AbortController().signal;try{f.advance(300001);f.stopRuntime();const output=(await f.runtime.list('unified',f.c.id,signal))[0]!,reader=await f.runtime.read({spaceId:'unified',caseId:f.c.id,outputId:output.outputId},signal);
  if(mode==='connection-quarantine')f.db.prepare('UPDATE personal_connections SET quarantined=1 WHERE id=?').run(f.connection.id);
  else if(mode==='invocation-quarantine')f.db.prepare('UPDATE personal_acp_invocations SET quarantined=1 WHERE id=?').run(f.p.id);
  else if(mode==='restored')f.db.prepare('UPDATE personal_vault SET restore_quarantined=1').run();
  else if(mode==='case-delete')f.cases.delete('unified',f.c.id,1,'owner',f.expected);
  else if(mode==='pause')f.connections.change('unified',f.connection.id,1,'pause',f.expected);
  else f.vault.lock();
  expect(()=>reader.assertCurrent()).toThrow();if(mode!=='lock')expect(f.connections.list('unified').connections[0]!.connection.diagnostic?.evidence.some(e=>e.operation==='acp_saved_roundtrip')??false).toBe(false);if(mode==='lock')await expect(f.runtime.list('unified',f.c.id,signal)).rejects.toThrow('解锁');else expect(await f.runtime.list('unified',f.c.id,signal)).toEqual([]);expect(f.sends()).toBe(1);
 }finally{await f.close();}}
});
test('UPGRADE.T06.929 connection summary never promotes incomplete, truncated or damaged native receipts',async()=>{
 for(const mode of ['truncated','digest','unknown','consent']){const f=await fixture();try{
  const objectId=`acp-invocation:${f.p.id}`,record=f.invocations.get('unified',f.p.id,f.expected),stored=f.vault.readCaseObject('unified',objectId)!;
  if(mode==='truncated')record.output!.truncated=true;
  else if(mode==='digest')record.output!.sha256='0'.repeat(64);
  else if(mode==='unknown')record.observation={state:'unknown',stopReason:null,remoteAcceptance:'unknown'};
  else record.consentDigest=null;
  f.db.transaction(()=>f.vault.writeCaseObject('unified',objectId,stored.revision+1,record)).immediate();
  expect(f.connections.list('unified').connections[0]!.connection.diagnostic).toBeNull();expect(f.sends()).toBe(1);
 }finally{await f.close();}}
});
