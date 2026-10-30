import {createHash,randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {HostError} from '@anyvia/contracts/host';
import type {IntegrationPairingSetup} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {PersonalIntegrationPairingSetups,type IntegrationPairingPlacement} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {BoundedOwnerTestWindow} from '../apps/gateway/src/adapters/bounded-owner-test-window.js';
import {PersonalBoundedOwnerTestAuthority} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-test.js';
import {boundedOwnerTestFixture} from './integration-bounded-owner-test-fixture.js';

/** Synthetic two-runtime continuation on the same isolated stores. No real
 * Source, Native lease, human approval, provider, or original profile is used. */
export async function approvedIncompleteFixture(options:{close?:boolean;expire?:boolean;phase?:'probe_requested'|'approval_requested'}={}){
  const f=await boundedOwnerTestFixture();try{
    const c=await f.setups.renew(f.actor,f.predecessor.id,f.request()),file=f.signed(c);await f.completion().import(f.actor,c.id,file);await f.record(c);
    // Both states are reached through product transitions in isolated stores.
    // The probe-only fixture is a subcase, not evidence of a real stop phase.
    if(options.phase==='approval_requested'){
      let interrupted=false;f.freshHook(async()=>{
        const phase=f.vault.withObservedTime(()=>f.db.transaction(()=>f.vault.readServiceObject<IntegrationPairingSetup>('integration','integration-pairing-setup:'+integrationDigest(c.id).slice(7))!.value.completion!.phase).immediate(),f.now);
        if(phase==='approval_requested'){interrupted=true;throw new HostError('FENCE_STALE');}
      });
      try{await f.completion().resume(f.actor,c.id);throw Error('fixture did not retain profile intent');}catch(error){if(!interrupted||!(error instanceof HostError)||error.code!=='FENCE_STALE')throw error;}finally{f.freshHook(async()=>{});}
    }
    const parent=await f.setups.get(f.actor,c.id);
    if(options.close!==false)f.authority.close('PUBLIC previous runtime stopped');if(options.expire!==false)f.advance(f.spec.hardStopAtMs-f.now()+1);
    let freshHook=async()=>{};const dispatch=new PersonalDispatch(f.db,f.vault,f.now),identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC operation auth Owner',f.now,dispatch,()=>freshHook()),application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey}),placement=new PersonalIntegrationPairingPlacement(f.ex.database,identities,'default',f.now);
    const spec=structuredClone(f.spec);spec.windowId=randomUUID();spec.startAtMs=f.now();spec.hardStopAtMs=f.now()+2700000;spec.boundedTestAuthorization.previousApprovalDigest=integrationDigest(file.approval).slice(7);
    const path=join(f.folder,'continuation-window.json'),bytes=JSON.stringify(spec),sha=createHash('sha256').update(bytes).digest('hex');writeFileSync(path,bytes,{flag:'wx',mode:0o600});const window=new BoundedOwnerTestWindow(path,sha,f.now,()=>1000),authority=new PersonalBoundedOwnerTestAuthority(f.db,f.vault,window,f.now);identities.attachBoundedOwnerTestAuthority(authority);dispatch.attachBoundedOwnerTestAuthority(authority);
    const make=(port:IntegrationPairingPlacement=placement)=>new PersonalIntegrationPairingSetups(f.db,f.vault,dispatch,application.permissions,identities,port,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now,application.intents),setups=make(),activate=()=>identities.boundedTestActor(f.anchor,file.approval,f.predecessorFile.invite,{setup:parent,assertOriginalCurrent:()=>setups.assertBoundedIncompleteCurrent(f.anchor,parent,authority.reference)}),completion=()=>new PersonalIntegrationPairingCompletion(setups,identities,application.permissions,application.intents,new PersonalIntegrationPairingCompletionPlacement(f.ex.database,identities,placement,(actor,v)=>setups.assertOriginalCurrent(actor,v),f.now),f.now);
    const request=()=>({operationId:randomUUID(),grantExpiresAt:spec.hardStopAtMs,approvalDigest:integrationDigest(file.approval),context:{connectionId:parent.scope.connectionId,previousApprovalDigest:integrationDigest(file.approval).slice(7),previousInviteId:parent.id,previousGrantRef:parent.grantId!,publicManifest:JSON.stringify(parent.input.manifest),expiresAt:f.now()+600000}});
    return{...f,previous:f,parent,file,dispatch,identities,application,placement,make,setups,activate,authority,window,spec,sha,request,completion,freshHook:(value:()=>Promise<void>)=>{freshHook=value;},cleanup:async()=>{authority.close('PUBLIC fixture complete');await f.cleanup();}};
  }catch(error){await f.cleanup();throw error;}
}
