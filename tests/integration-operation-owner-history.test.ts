// Original SQLite and Execution stores; identity/Host ports remain fixtures.
// This tests recovery, not Native pairing or a real task/model completion.
import {expect,it,vi} from 'vitest';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';

it('lists a committed unknown operation after reload and queries the same effect without enqueueing again',async()=>{
 const f=await originalExecutionFixture();try{
  const actor={...f.actor,scope:{...f.actor.scope,session:{id:'fixture-session',generation:'1'}}},draft=f.draft('PUBLIC-owner-lost-result');
  const enqueue=f.execution.enqueue.bind(f.execution),calls=vi.spyOn(f.execution,'enqueue').mockImplementation(async(...args)=>{await enqueue(...args);throw Error('PUBLIC lost execution acknowledgement');});
  await expect(f.commands.submit(actor,draft)).rejects.toThrow('PUBLIC lost execution acknowledgement');
  const before=f.db.serialize(),scopeBudget=f.dispatch.inspectBudget(f.grant.id),history=f.intents.ownerHistory({...actor,scope:{...actor.scope,session:{id:'PUBLIC-new-login',generation:'2'}}},draft.connectionId,null);
  expect(history).toMatchObject({items:[{operationId:draft.operationId,operation:'task.create',state:'execution_attempted',effectId:null}],next:null});expect(f.db.serialize().equals(before)).toBe(true);
  expect(history.items[0]).not.toHaveProperty('payload');expect(history.items[0]).not.toHaveProperty('grantRef');expect(history.items[0]).not.toHaveProperty('binding');
  expect(await f.commands.operation(actor,draft.connectionId,draft.operationId)).toBeNull();
  const recovered=f.intents.ownerHistory(actor,draft.connectionId,null);expect(recovered.items[0]).toMatchObject({operationId:draft.operationId,state:'execution_recorded',effectId:expect.any(String)});expect(calls).toHaveBeenCalledOnce();
  expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});expect(f.dispatch.inspectBudget(f.grant.id)).toEqual(scopeBudget);
 }finally{vi.restoreAllMocks();await f.close();}
});

it('history rejects another device and delegated caller and does not execute staged commands',async()=>{
 const f=await originalExecutionFixture();try{
  const actor={...f.actor,scope:{...f.actor.scope,session:{id:'fixture-session',generation:'1'}}},draft=f.draft('PUBLIC-staged-history');f.intents.stage(actor,draft);
  const enqueue=vi.spyOn(f.execution,'enqueue');expect(f.intents.ownerHistory(actor,draft.connectionId,null).items).toMatchObject([{operationId:draft.operationId,state:'staged',effectId:null}]);expect(enqueue).not.toHaveBeenCalled();
  expect(()=>f.intents.ownerHistory({...actor,scope:{...actor.scope,device:'PUBLIC-other-device'}},draft.connectionId,null)).toThrow('TENANT_MISMATCH');
  expect(()=>f.intents.ownerHistory({...actor,originalScopeGrantId:f.grant.id},draft.connectionId,null)).toThrow('AUTH_REVOKED');
  expect(()=>f.intents.ownerHistory(actor,draft.connectionId,'PUBLIC-invalid-cursor')).toThrow();
 }finally{vi.restoreAllMocks();await f.close();}
});

it('history pages immutable original IDs and refuses a changed projection',async()=>{
 const f=await originalExecutionFixture();try{
  const actor={...f.actor,scope:{...f.actor.scope,session:{id:'fixture-session',generation:'1'}}},connectionId=f.draft('').connectionId;
  for(let i=0;i<50;i++)f.intents.stage(actor,f.draft('PUBLIC-history-'+i));
  const first=f.intents.ownerHistory(actor,connectionId,null),last=f.intents.ownerHistory(actor,connectionId,first.next);expect(first.items).toHaveLength(48);expect(last.items).toHaveLength(2);expect(last.next).toBeNull();expect(new Set([...first.items,...last.items].map(v=>v.operationId)).size).toBe(50);
  const sql=(f.db.prepare("SELECT sql FROM sqlite_master WHERE name='personal_integration_operation_identity'").get()as {sql:string}).sql;
  f.db.exec('DROP TRIGGER personal_integration_operation_identity');f.db.prepare('UPDATE personal_integration_operations SET object_id=? WHERE operation_id=?').run('integration-intent:PUBLIC-missing',first.items[0]!.operationId);f.db.exec(sql);
  expect(()=>f.intents.ownerHistory(actor,connectionId,null)).toThrow('RESTORE_QUARANTINED');
 }finally{await f.close();}
});

it('keeps original metadata readable after business grant revocation without granting result disclosure or another attempt',async()=>{
 const f=await originalExecutionFixture();try{
  const draft=f.draft('PUBLIC-before-scope-revoke');await f.commands.submit(f.actor,draft);
  f.dispatch.revokeOwnerGrant(f.grant.id,f.grant.revision,f.expected);const s=f.vault.status(),actor={...f.actor,scope:{...f.actor.scope,session:{id:'fixture-session',generation:'1'}},ownerBoundary:{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence}};
  const calls=vi.spyOn(f.execution,'enqueue');expect(f.intents.ownerHistory(actor,draft.connectionId,null).items).toMatchObject([{operationId:draft.operationId,state:'execution_recorded'}]);
  expect(await f.commands.operation(actor,draft.connectionId,draft.operationId)).toBeNull();expect(calls).not.toHaveBeenCalled();
  await expect(f.commands.submit(actor,f.draft('PUBLIC-no-new-authority'))).rejects.toThrow();expect(calls).not.toHaveBeenCalled();
 }finally{vi.restoreAllMocks();await f.close();}
});
