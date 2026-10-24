import {expect,it} from 'vitest';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';

/** Real Original grant/Dispatch+saga+Execution, synthetic identity/directory.
 * No WebAuthn proof has been issued in this fixture. A nonempty string must
 * never be treated as proof merely because the original scope permits bind. */
it('rejects an arbitrary nonempty strongAuthRef before any Original intent or sole Execution effect is created',async()=>{
  const f=await originalExecutionFixture(fixtureTime,['session.bind']);try{
    const draft:IntegrationDraft={...f.draft('PUBLIC-unverified-sensitive-bind'),operation:'session.bind',objectId:'PUBLIC-original-session',payload:{nativeSessionId:'PUBLIC-original-session',target:f.connection.manifest.workspaces[0]!,strongAuthRef:'PUBLIC-arbitrary-nonempty-ref'}};
    await expect(f.commands.submit(f.actor,draft)).rejects.toThrow('CAPABILITY_UNVERIFIED');
    expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:0});
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();}
});
