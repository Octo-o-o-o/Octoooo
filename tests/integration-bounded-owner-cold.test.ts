import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {BoundedOwnerTestWindow} from '../apps/gateway/src/adapters/bounded-owner-test-window.js';
import {PersonalBoundedOwnerTestAuthority} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-test.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {PersonalIntegrationPairingSetups} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {boundedOwnerTestFixture} from './integration-bounded-owner-test-fixture.js';

// Additional cold-start regression evidence against the frozen product
// candidate. Real isolated stores and a synthetic historical Owner link only.
it('uses a new explicit bounded source after ordinary vault unlock without relinking or refreshing genuine historical UV',async()=>{
  const f=await boundedOwnerTestFixture();try{
    const linkId='integration-owner-link:'+integrationDigest([f.actor.scope.tenant,f.actor.scope.actor,f.actor.scope.device]).slice(7),link=f.vault.readServiceObject('integration',linkId),strongAt=f.anchor.scope.activatedStrongAuthAt;
    f.vault.lock();await f.vault.unlock('PUBLIC original Execution bridge fixture');expect(f.vault.status().vaultGeneration).toBeGreaterThan(f.actor.ownerBoundary.vaultGeneration);
    const spec={...structuredClone(f.spec),windowId:randomUUID(),startAtMs:f.now(),hardStopAtMs:f.now()+2700000},file=join(f.folder,'cold-window.json'),bytes=JSON.stringify(spec);writeFileSync(file,bytes,{flag:'wx',mode:0o600});
    const window=new BoundedOwnerTestWindow(file,createHash('sha256').update(bytes).digest('hex'),f.now),authority=new PersonalBoundedOwnerTestAuthority(f.db,f.vault,window,f.now),dispatch=new PersonalDispatch(f.db,f.vault,f.now),identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC operation auth Owner',f.now,dispatch);
    dispatch.attachBoundedOwnerTestAuthority(authority);identities.attachBoundedOwnerTestAuthority(authority);const application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey}),placement=new PersonalIntegrationPairingPlacement(f.ex.database,identities,'default',f.now),setups=new PersonalIntegrationPairingSetups(f.db,f.vault,dispatch,application.permissions,identities,placement,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now,application.intents);
    const actor=await identities.boundedTestActor(f.anchor,f.approved.approval,f.predecessorFile.invite);expect(identities.describe(actor.scope).state).toBe('stale');expect(actor.strongAuthAt).toBe(strongAt);expect(actor.scope.session).toBeUndefined();
    const before=f.grantCount().n,renewed=await setups.renew(actor,f.predecessor.id,{...f.request(),grantExpiresAt:spec.hardStopAtMs});expect(renewed.state).toBe('proposed');expect(renewed.scope.expected.vaultGeneration).toBe(f.vault.status().vaultGeneration);expect(renewed.scope.activatedStrongAuthAt).toBe(strongAt);expect(renewed.scope.boundedTestAuthorization).toEqual(authority.reference);expect(f.vault.readServiceObject('integration',linkId)).toEqual(link);expect(f.grantCount().n).toBe(before+1);authority.close('isolated cold regression done');
  }finally{await f.cleanup();}
});
