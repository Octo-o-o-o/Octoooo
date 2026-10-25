import {expect,it,vi} from 'vitest';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';

// Real isolated Original SQLite staging; identity/directory ports are synthetic.
// These component cases do not establish Native dispatch or joint acceptance.
it('commits a worker handoff with the Original intent before any Execution call',async()=>{
  const f=await originalExecutionFixture(),enqueue=vi.spyOn(f.execution,'enqueue');
  try{
    f.db.exec('CREATE TABLE public_schedule_handoff(operation_id TEXT PRIMARY KEY)');
    const draft=f.draft('PUBLIC-worker-prepared'),record=await f.commands.prepareWithOriginalCommit(f.actor,draft,()=>{
      expect(f.db.inTransaction).toBe(true);f.db.prepare('INSERT INTO public_schedule_handoff VALUES(?)').run(draft.operationId);
    });
    expect(enqueue).not.toHaveBeenCalled();expect(record.command.operationId).toBe(draft.operationId);
    expect(record.state).toBe('staged');expect(record.effectId).toBeNull();
    expect(f.intents.inspect(f.actor,draft.connectionId,draft.operationId)).toEqual(record);
    expect(f.db.prepare('SELECT operation_id FROM public_schedule_handoff').all()).toEqual([{operation_id:draft.operationId}]);
  }finally{enqueue.mockRestore();await f.close();}
});
it('rolls both Original staging and the handoff back if the synchronous join fails',async()=>{
  const f=await originalExecutionFixture(),enqueue=vi.spyOn(f.execution,'enqueue');
  try{
    f.db.exec('CREATE TABLE public_schedule_handoff(operation_id TEXT PRIMARY KEY)');
    const draft=f.draft('PUBLIC-worker-rollback'),before=f.dispatch.inspectGrant(f.grant.id);
    await expect(f.commands.prepareWithOriginalCommit(f.actor,draft,()=>{
      f.db.prepare('INSERT INTO public_schedule_handoff VALUES(?)').run(draft.operationId);throw Error('PUBLIC Original join failed');
    })).rejects.toThrow('PUBLIC Original join failed');
    expect(f.intents.inspect(f.actor,draft.connectionId,draft.operationId)).toBeNull();
    expect(f.db.prepare('SELECT count(*) n FROM public_schedule_handoff').get()).toEqual({n:0});
    expect(f.dispatch.inspectGrant(f.grant.id)).toEqual(before);expect(enqueue).not.toHaveBeenCalled();
  }finally{enqueue.mockRestore();await f.close();}
});
it('continues the durably prepared operation and confirms its actual Execution mapping',async()=>{
  const f=await originalExecutionFixture(),enqueue=vi.spyOn(f.execution,'enqueue');
  try{
    const draft=f.draft('PUBLIC-worker-continue');await f.commands.prepareWithOriginalCommit(f.actor,draft,()=>{});
    const result=await f.commands.continueStaged(f.actor,draft.connectionId,draft.operationId);
    expect(result.operationId).toBe(draft.operationId);expect(enqueue).toHaveBeenCalledTimes(1);
    expect(f.intents.inspect(f.actor,draft.connectionId,draft.operationId)?.effectId).toBe(result.effectId);
    expect(await f.commands.continueStaged(f.actor,draft.connectionId,draft.operationId)).toEqual(result);
    expect(enqueue).toHaveBeenCalledTimes(1);
  }finally{enqueue.mockRestore();await f.close();}
});
it('retains an attempted handoff for query only after an unknown Execution result',async()=>{
  const f=await originalExecutionFixture(),enqueue=vi.spyOn(f.execution,'enqueue').mockRejectedValueOnce(Error('PUBLIC lost Execution response'));
  try{
    const draft=f.draft('PUBLIC-worker-unknown');await f.commands.prepareWithOriginalCommit(f.actor,draft,()=>{});
    await expect(f.commands.continueStaged(f.actor,draft.connectionId,draft.operationId)).rejects.toThrow('PUBLIC lost Execution response');
    const original=f.intents.inspect(f.actor,draft.connectionId,draft.operationId);expect(original).toMatchObject({state:'execution_attempted',effectId:null});
    await expect(f.commands.continueStaged(f.actor,draft.connectionId,draft.operationId)).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(enqueue).toHaveBeenCalledTimes(1);expect(f.intents.inspect(f.actor,draft.connectionId,draft.operationId)).toEqual(original);
    await expect(f.commands.continueStaged(f.actor,draft.connectionId,'PUBLIC-never-staged')).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(enqueue).toHaveBeenCalledTimes(1);
  }finally{enqueue.mockRestore();await f.close();}
});
