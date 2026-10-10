import {validOwnerHttpContract} from "../protocol/src/owner-contracts.js";
import {personalAcpHttp} from "../apps/gateway/src/gateway/personal-acp-http.js";
import type {PersonalHumanRuntime} from "../apps/gateway/src/gateway/personal-human-runtime.js";
import Database from 'better-sqlite3';
import {randomUUID,createHash} from 'node:crypto';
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
test('ACP local history survives pause and restore quarantine without native access',async()=>{
 const f=await fixture();try{
 f.stopRuntime();const before=f.bindingReads();f.connections.change('unified',f.connection.id,1,'pause',f.expected);
 const page=f.invocations.list('unified',f.connection.id,1);expect(page.invocations[0]?.id).toBe(f.p.id);
 expect(f.invocations.history('unified',f.connection.id,f.p.id).output?.text).toBe(f.reply);
 f.db.prepare('UPDATE personal_acp_invocations SET quarantined=1 WHERE id=?').run(f.p.id);f.db.prepare('UPDATE personal_vault SET restore_quarantined=1').run();
 expect(f.invocations.history('unified',f.connection.id,f.p.id).quarantined).toBe(true);
 expect(()=>f.invocations.history('unified',randomUUID(),f.p.id)).toThrow();expect(()=>f.invocations.list('missing',f.connection.id)).toThrow();
 expect(f.bindingReads()).toBe(before);expect(f.sends()).toBe(1);f.vault.lock();expect(()=>f.invocations.list('unified',f.connection.id)).toThrow();
 }finally{await f.close();}
});
test('ACP history cursor binds owner epochs and exact connection; unknown and truncated replies remain honest',async()=>{
 const f=await fixture();try{
 const second=f.invocations.preview({...f.input,clientId:randomUUID(),prompt:'Second saved prompt'});const page=f.invocations.list('unified',f.connection.id,1);expect(page.nextCursor).toBeTypeOf('string');expect(f.invocations.list('unified',f.connection.id,1,page.nextCursor!).invocations).toHaveLength(1);
 expect(()=>f.invocations.list('unified',f.connection.id,51)).toThrow();expect(()=>f.invocations.list('unified',f.connection.id,1,page.nextCursor!+'a')).toThrow();
 f.connections.change('unified',f.connection.id,1,'pause',f.expected);expect(()=>f.invocations.list('unified',f.connection.id,1,page.nextCursor!)).toThrow('expired');expect(f.invocations.list('unified',f.connection.id).invocations).toHaveLength(2);
 const fresh=f.invocations.list('unified',f.connection.id,1).nextCursor!;f.connections.change('unified',f.connection.id,2,'readd',f.expected);expect(()=>f.invocations.list('unified',f.connection.id,1,fresh)).toThrow('expired');expect(f.invocations.history('unified',f.connection.id,f.p.id).output?.text).toBe(f.reply);
 const objectId=`acp-invocation:${second.id}`,stored=f.vault.readCaseObject('unified',objectId)!;second.observation={state:'unknown',stopReason:null,remoteAcceptance:'unknown'};second.output={text:'partial',truncated:true,sha256:createHash('sha256').update('partial').digest('hex')};f.db.transaction(()=>f.vault.writeCaseObject('unified',objectId,stored.revision+1,second)).immediate();expect(f.invocations.history('unified',f.connection.id,second.id)).toMatchObject({observation:{state:'unknown'},output:{truncated:true}});
 expect(()=>f.invocations.history('unified',f.connection.id,second.id,{...f.expected,authorityEpoch:f.expected.authorityEpoch+1})).toThrow();
 const current=f.invocations.list('unified',f.connection.id,1).nextCursor!;f.db.prepare('UPDATE personal_vault SET restriction_sequence=restriction_sequence+1').run();expect(()=>f.invocations.list('unified',f.connection.id,1,current)).toThrow('expired');
 }finally{await f.close();}
});
test('ACP history Owner route rechecks authentication after body and validates bounded contract',async()=>{
 const f=await fixture();try{
 let denied=false,calls=0,response:unknown;const invoke=(body:unknown)=>personalAcpHttp('POST',new URL('http://localhost/v3/owner/personal/acp-invocations'),{owner(){calls++;if(denied&&calls===2)throw Error('Owner expired');},human:{acp:{invocations:f.invocations}} as unknown as PersonalHumanRuntime,async readJson(){return body;},reply(_status,value){response=value;}});
 denied=true;await expect(invoke({action:'list',spaceId:'unified',connectionId:f.connection.id,expected:f.expected})).rejects.toThrow('Owner expired');denied=false;
 await invoke({action:'list',spaceId:'unified',connectionId:f.connection.id,expected:f.expected});expect(validOwnerHttpContract('personal-acp-invocations',response)).toBe(true);expect(validOwnerHttpContract('personal-acp-invocations',{...(response as object),unexpected:true})).toBe(false);
 await invoke({action:'history',spaceId:'unified',connectionId:f.connection.id,id:f.p.id,expected:f.expected});expect(validOwnerHttpContract('personal-acp-invocations',response)).toBe(true);expect(response).toMatchObject({kind:'history',prompt:f.input.prompt,output:{text:f.reply}});
 await expect(invoke({action:'list',spaceId:'unified',connectionId:f.connection.id,limit:51,expected:f.expected})).rejects.toThrow();await expect(invoke({action:'history',spaceId:'unified',connectionId:randomUUID(),id:f.p.id,expected:f.expected})).rejects.toThrow();
 await expect(invoke({action:'list',spaceId:'unified',connectionId:f.connection.id,expected:{...f.expected,authorityEpoch:f.expected.authorityEpoch+1}})).rejects.toThrow();expect(f.sends()).toBe(1);
 }finally{await f.close();}
});
