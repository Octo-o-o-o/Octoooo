// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import {expect,it,vi} from 'vitest';
import {composePersonalIntegrationCommands,unpreparedIntegrationMemoryCompiler} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

it('ordinary composition retains the original intent, quota and final revocation instead of widening Execution authority',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await originalExecutionFixture();
  try{
    const application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities:{assertCurrent:()=>{},assert:async()=>{}},installationId:'fixture-gateway',signing:f.ex.signing.privateKey});
    const before=f.ex.raw.prepare('SELECT data FROM collaboration_budgets ORDER BY id').all(),draft=f.draft('PUBLIC-ordinary-runtime-composition');
    const first=await application.commands.submit(f.actor,draft);expect(await application.commands.submit(f.actor,draft)).toEqual(first);
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual({n:0});
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effect_authorizations').get()).toEqual({n:0});
    expect(f.ex.raw.prepare('SELECT data FROM collaboration_budgets ORDER BY id').all()).toEqual(before);
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
    const offers=await application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);
    f.dispatch.revokeOwnerGrant(f.grant.id,f.grant.revision,f.expected);
    let writes=0;expect(()=>application.commands.finalOffer(offers[0]!,()=>{writes++;})).toThrow();expect(writes).toBe(0);
  }finally{await f.close();clock.mockRestore();}
});

it('unprepared local Memory fails closed and cannot become an empty original data grant',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await originalExecutionFixture();
  try{
    const connection=f.intents.connectionMetadata(f.draft('').connectionId),draft=f.draft('PUBLIC-unprepared-memory');
    expect(unpreparedIntegrationMemoryCompiler.grant(f.actor,connection,draft)).toMatchObject({recordIds:[]});
    for(const body of [{memoryPackets:[{packetId:'PUBLIC-unprepared'}]},{nested:{packetId:'PUBLIC-unprepared',records:[]}},{nested:{ownerSystem:'anyvia',recordId:'PUBLIC-record'}}]){
      const changed=structuredClone(draft);Object.assign(changed.payload,body);
      expect(()=>unpreparedIntegrationMemoryCompiler.grant(f.actor,connection,changed)).toThrow('CAPABILITY_UNVERIFIED');
    }
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();clock.mockRestore();}
});
