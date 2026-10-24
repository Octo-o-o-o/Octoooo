// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import{expect,it,vi}from'vitest';
import{IntegrationExecutionTransactions}from'../apps/gateway/src/modules/execution/application/integration-transactions.js';
import{IntegrationCommands}from'../apps/gateway/src/modules/personal/application/integration-commands.js';
import{decodeIntegrationCommand,type IntegrationCommand}from'../protocol/src/integration.js';
import{integrationPayloadDigest}from'../protocol/src/integration-digest.js';
import{CommitUnknown,type ExecutionDatabase}from'../apps/gateway/src/modules/execution/ports/database.js';
import{originalExecutionFixture}from'./integration-original-execution-fixture.js';
import{submission}from'./multi-device-fixture.js';

it('uses the original scope and final quota without creating generic Execution permission or widening zero budgets',async()=>{
  const f=await originalExecutionFixture();try{
    const budgets=f.ex.raw.prepare('SELECT data FROM collaboration_budgets ORDER BY id').all(),reference=vi.spyOn(f.reference,'reference');
    const result=await f.commands.submit(f.actor,f.draft('PUBLIC-original-command'));
    expect(await f.commands.submit(f.actor,f.draft('PUBLIC-original-command'))).toEqual(result);
    expect(reference).toHaveBeenCalledTimes(1);
    const record=f.intents.inspect(f.actor,f.draft('').connectionId,'PUBLIC-original-command')!,command=decodeIntegrationCommand(record.command);
    expect(await f.execution.enqueue(f.scope,command,record.refs)).toEqual({effectId:result.effectId,duplicate:true});
    expect(reference).toHaveBeenCalledTimes(1);
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual({n:0});
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effect_authorizations').get()).toEqual({n:0});
    expect(f.ex.raw.prepare('SELECT data FROM collaboration_budgets ORDER BY id').all()).toEqual(budgets);
    expect(()=>f.ex.raw.exec("UPDATE collaboration_effects SET data=json_set(data,'$.integration_personal_reference.scopeGrantRevision','9','$.revision',CAST(revision+1 AS TEXT)),revision=revision+1")).toThrow('immutable_execution_identity');
    const offers=await f.execution.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);
    let writes=0;f.commands.finalOffer(offers[0]!,()=>{writes++;});expect(writes).toBe(1);
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:1,costReservedMicros:100});
    await expect(f.ex.transactions.submitTask(f.scope,submission('PUBLIC-no-generic-bypass'))).rejects.toThrow();
  }finally{await f.close();}
});

it('requires the exact durably attempted original intent and keeps the legacy Execution policy strict',async()=>{
  const f=await originalExecutionFixture();try{
    const staged=f.intents.stage(f.actor,f.draft('PUBLIC-exact-original')),command=decodeIntegrationCommand(staged.command);
    expect(()=>f.intents.executionReference(command,staged.refs)).toThrow('AUTH_REVOKED');
    expect(f.intents.beginExecution(f.actor,staged.key)).toBe(true);
    expect(()=>f.intents.executionReference(command,{...staged.refs,profileId:'other-profile'})).toThrow('AUTH_REVOKED');
    const changed=structuredClone(command) as IntegrationCommand<'task.create'>;changed.payload.input.text='PUBLIC altered body';changed.payloadDigest=integrationPayloadDigest(changed);
    expect(()=>f.intents.executionReference(changed,staged.refs)).toThrow('AUTH_REVOKED');
    const legacy=new IntegrationExecutionTransactions(f.ex.database,f.encryption,f.signer);
    await expect(legacy.enqueue(f.scope,command,staged.refs)).rejects.toThrow('AUTH_REVOKED');
    const forged=new IntegrationExecutionTransactions(f.ex.database,f.encryption,f.signer,{reference:(c,r)=>({...f.reference.reference(c,r),grantId:'another-child-grant'})});
    await expect(forged.enqueue(f.scope,command,staged.refs)).rejects.toThrow('AUTH_REVOKED');
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();}
});

it('rechecks the actual Personal revocation at final release after Execution has already committed',async()=>{
  const f=await originalExecutionFixture();try{
    await f.commands.submit(f.actor,f.draft('PUBLIC-before-revoke'));
    f.dispatch.revokeOwnerGrant(f.grant.id,f.grant.revision,f.expected);
    const offers=await f.execution.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);
    let writes=0;expect(()=>f.commands.finalOffer(offers[0]!,()=>{writes++;})).toThrow();expect(writes).toBe(0);
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();}
});

it('queries the same committed effect after a lost database acknowledgement and never renews the original reference',async()=>{
  const f=await originalExecutionFixture();try{
    let fail=true;
    const database:ExecutionDatabase={engine:f.ex.database.engine,close:async()=>{},transact:async(scope,plan)=>{
      let inserted=false;const result=await f.ex.database.transact(scope,{...plan,apply:(rows,time)=>{const value=plan.apply(rows,time);inserted=value.writes.some(w=>w.table==='effects'&&w.expectedRevision===null);return value;}});
      if(inserted&&fail){fail=false;throw new CommitUnknown(scope.requestId);}return result;
    }};
    const reference=vi.spyOn(f.reference,'reference'),execution=new IntegrationExecutionTransactions(database,f.encryption,f.signer,f.reference),commands=new IntegrationCommands(f.intents,execution,{assertCurrent:()=>{},assert:async()=>{}}),draft=f.draft('PUBLIC-lost-db-ack');
    await expect(commands.submit(f.actor,draft)).rejects.toThrow('COMMIT_UNKNOWN');
    const recovered=await commands.submit(f.actor,draft);expect(recovered.receipt).toBeNull();expect(recovered.effectId).toBeTruthy();
    expect(reference).toHaveBeenCalledTimes(1);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();}
});

it('cannot hand an original-Personal effect through a runtime missing its original authority port',async()=>{
  const f=await originalExecutionFixture();try{
    await f.commands.submit(f.actor,f.draft('PUBLIC-missing-original-port'));
    const other=new IntegrationExecutionTransactions(f.ex.database,f.encryption,f.signer);
    expect(await other.offer(f.host,f.host.actor)).toEqual([]);
    expect(JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_effects').get() as {data:string}).data)).toMatchObject({state:'integration_unknown',reason:'original_personal_reference_unavailable'});
  }finally{await f.close();}
});
