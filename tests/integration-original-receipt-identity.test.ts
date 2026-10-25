import {it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {IntegrationReceipt} from '@anyvia/contracts/integration';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
/** Actual Original Vault/link/Dispatch and encrypted Execution receipt. The
 * authenticated session, Native receipt and Recovery are explicit fixture
 * inputs; no actual Native, passkey ceremony or joint acceptance is claimed. */
for(const method of ['submit','operation']as const)it.each(['link-revoked','owner-rotated']as const)(method+' withholds the original receipt if %s after the final Execution read commits',async change=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await originalExecutionFixture();let fingerprint='PUBLIC-receipt-Owner';
  try{
    await f.ex.database.transact(f.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:fixtureTime}}]};}});
    const identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=>fingerprint,()=>fixtureTime,f.dispatch),session={tenant:f.scope.tenant,actor:f.scope.actor,device:f.scope.device!,csrf:'PUBLIC receipt identity fixture',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
    await identities.link(session,f.expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0});
    const actor=await identities.actor(session,f.expected,'PUBLIC-original-receipt'),application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey}),draft=f.draft('PUBLIC-original-receipt-'+method+'-'+change);
    const submitted=await application.commands.submit(actor,draft),offer=(await application.integration.offer(f.host,f.host.actor))[0]!;
    application.commands.finalOffer(offer,()=>{});
    const c=offer.command,receipt:IntegrationReceipt={...golden.receipt,contractVersion:c.contractVersion,schemaDigest:c.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest,executionState:'succeeded',receivedAt:fixtureTime,reason:'PUBLIC synthetic completed native receipt'};
    await application.integration.receipt(f.host,f.host.actor,submitted.effectId,receipt);
    const existing=application.integration.existing.bind(application.integration);
    vi.spyOn(application.integration,'existing').mockImplementation(async(...args)=>{
      const value=await existing(...args);expect(value?.receipt).toEqual(receipt);
      if(change==='link-revoked')await identities.revoke(actor,1);else fingerprint='PUBLIC-rotated-receipt-Owner';
      return value;
    });
    await expect(method==='submit'?application.commands.submit(actor,draft):application.commands.operation(actor,draft.connectionId,draft.operationId)).rejects.toThrow('AUTH_REVOKED');
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
  }finally{await f.close();clock.mockRestore();}
});
