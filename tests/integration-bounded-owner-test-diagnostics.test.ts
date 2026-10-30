import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it,vi} from 'vitest';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {approvedIncompleteFixture} from './integration-approved-incomplete-renewal-fixture.js';
import {PersonalBoundedOwnerTestDriver} from '../apps/gateway/src/gateway/personal-bounded-owner-test-driver.js';

async function stopped(driver:PersonalBoundedOwnerTestDriver){const deadline=performance.now()+5000;while(!driver.status().error){if(performance.now()>deadline)throw Error('isolated diagnostic timed out');await new Promise(resolve=>setTimeout(resolve,20));}}
it.each(['discovery','before-source','after-source']as const)('retains the fixed failure stage at %s while closing the same Source and window',async failure=>{
  const f=await approvedIncompleteFixture({phase:'approval_requested'}),driver=new PersonalBoundedOwnerTestDriver({personal:f.vault,authority:f.authority,pairings:f.setups,completion:f.completion(),identities:f.identities,commands:f.application.commands,assertRuntime:()=>{},hostReady:async()=>false,publicSetup:()=>{throw Error('must stop before D');}});try{
    const before=f.grantCount().n,source=f.parent.scope.boundedTestAuthorization!;driver.exchange.writePublic('predecessor-invite',f.predecessorFile.invite);driver.exchange.writePublic('native-retained-approval',{format:'anyvia.native-retained-renewal/1',approval:f.parent.completion!.file.approval,approvalDigest:f.spec.boundedTestAuthorization.previousApprovalDigest,historicalOnly:true,previousWindowId:source.windowId,previousWindowSha256:source.windowSha256});
    if(failure==='discovery')vi.spyOn(f.setups,'boundedTestOriginalConnection').mockImplementation(()=>{throw new HostError('AUTH_REVOKED');});
    let calls=0;f.freshHook(async()=>{calls++;if(failure==='before-source'&&calls===1||failure==='after-source'&&calls===2)throw new HostError('FENCE_STALE');});
    driver.start();await stopped(driver);const failedStage=failure==='discovery'?'discovering_retained_original':failure==='before-source'?'recovering_before_source':'checking_activated_source_actor';expect(driver.status()).toMatchObject({state:'stopped_query_original',failedStage,error:failure==='discovery'?'AUTH_REVOKED':'FENCE_STALE'});
    expect(JSON.parse(readFileSync(join(driver.exchange.directory,'owner-stop-result.json'),'utf8'))).toMatchObject({failedStage});expect(existsSync(join(driver.exchange.directory,'owner-ready.request.json'))).toBe(false);expect(existsSync(join(driver.exchange.directory,'owner-stop.request.json'))).toBe(true);expect(f.grantCount().n).toBe(before);expect(f.authority.status().taskClaimed).toBe(false);
    const audit=f.vault.withObservedTime(()=>f.db.transaction(()=>f.vault.readServiceObject<{events:{kind:string}[]}>('integration','integration-owner-test:'+integrationDigest(f.spec.windowId).slice(7))).immediate(),f.now);expect(audit?.value.events.map(e=>e.kind)??null).toEqual(failure==='after-source'?['activated','closed']:null);
  }finally{vi.restoreAllMocks();await driver.close();await f.cleanup();}
});
