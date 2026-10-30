import {expect,it,vi} from 'vitest';
import {join} from 'node:path';
import {successorFixture} from './integration-bounded-successor-fixture.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {PersonalIntegrationScheduleRuntime} from '../apps/gateway/src/gateway/personal-integration-schedule-runtime.js';
import {PersonalExecutionHostControl} from '../apps/gateway/src/gateway/personal-execution-host-control.js';
import {IntegrationExecutionTransactions} from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';

it('actual runtime installs fixed Host selection before restoring listeners and never starts ordinary schedules',async()=>{
  const f=await successorFixture(),start=vi.spyOn(PersonalIntegrationScheduleRuntime.prototype,'start'),
    restore=vi.spyOn(PersonalExecutionHostControl.prototype,'restore'),restrict=vi.spyOn(IntegrationExecutionTransactions.prototype,'restrictHostPolling');
  let runtime:PersonalExecutionRuntime|undefined;
  try{
    const before=f.ciphertextSnapshot();f.vault.lock();
    runtime=await PersonalExecutionRuntime.open(join(f.folder,'PUBLIC-startup-home'),'http://localhost:18787',f.db,f.vault,new PersonalDispatch(f.db,f.vault,f.now),()=> 'PUBLIC fingerprint',undefined,f.window);
    expect(restrict).toHaveBeenCalledTimes(1);expect(restore).toHaveBeenCalledTimes(1);
    expect(restrict.mock.invocationCallOrder[0]!).toBeLessThan(restore.mock.invocationCallOrder[0]!);
    expect(start).not.toHaveBeenCalled();expect(runtime.integration.hostPollingRestricted).toBe(true);
    expect(runtime.schedules.status()).toMatchObject({cycles:0,connections:0});expect(f.ciphertextSnapshot()).toEqual(before);
  }finally{await runtime?.close();start.mockRestore();restore.mockRestore();restrict.mockRestore();await f.cleanup();}
});

it('rejects an initially unlocked successor runtime before listener restore or scheduling',async()=>{
  const f=await successorFixture(),start=vi.spyOn(PersonalIntegrationScheduleRuntime.prototype,'start'),restore=vi.spyOn(PersonalExecutionHostControl.prototype,'restore');
  try{
    await expect(PersonalExecutionRuntime.open(join(f.folder,'PUBLIC-unlocked-home'),'http://localhost:18787',f.db,f.vault,new PersonalDispatch(f.db,f.vault,f.now),()=> 'PUBLIC fingerprint',undefined,f.window)).rejects.toThrow('AUTH_REVOKED');
    expect(start).not.toHaveBeenCalled();expect(restore).not.toHaveBeenCalled();
  }finally{start.mockRestore();restore.mockRestore();await f.cleanup();}
});
