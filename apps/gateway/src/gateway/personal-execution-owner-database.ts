import {HostError,canonicalHost,identifier,decimal} from '@anyvia/contracts/host';
import type {ExecutionDatabase,StoredEntity,TransactionPlan,TxScope} from '../modules/execution/ports/database.js';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import {hostEnrollmentNeedsReauthorization} from '../modules/execution/domain/host-enrollment.js';

/** A transaction fence for product setup commands, not a permission store.
 * The original session/member/device are read again in the committing database
 * transaction. The original Personal boundary/link is checked synchronously
 * there too, after any adapter queue wait. This port cannot be used by Host
 * cleanup or background work and never grants a model/tool effect. */
export interface PersonalOwnerCommitFence {authorityId:string;authorityEpoch:string;assertCurrent():void;testAuthorization?:{kind:'bounded_owner_test';executionIdentity:{deviceGeneration:string;host:{id:string;generation:string;resourceFence:string;publicKey:string;fingerprint:string;trustProfile:string}};assertCurrent():void}}
export function personalOwnerExecutionDatabase(database:ExecutionDatabase,actorInput:IntegrationActor,original:PersonalOwnerCommitFence):ExecutionDatabase {
  const actor=structuredClone(actorInput),names=['personal_owner_session','personal_owner_member','personal_owner_device','personal_owner_tenant','personal_owner_test_host'];
  const authorityId=identifier(original.authorityId),authorityEpoch=decimal(original.authorityEpoch),assertOriginal=original.assertCurrent;
  const test=original.testAuthorization;
  if(!!test!==!!actor.boundedTestAuthorization||test&&(test.kind!=='bounded_owner_test'||test.assertCurrent.constructor.name==='AsyncFunction'||actor.scope.session)||actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!test&&!actor.scope.session)throw new HostError('AUTH_REVOKED');
  return{engine:database.engine,close:async()=>{},async transact<T>(scope:TxScope,plan:TransactionPlan<T>){
    scope=structuredClone(scope);
    if(scope.service||scope.tenant!==actor.scope.tenant||scope.actor!==actor.scope.actor||scope.device!==actor.scope.device||canonicalHost(scope.session??null)!==canonicalHost(actor.scope.session??null)||plan.metadataOnly||plan.reads.some(read=>names.includes(read.name)))throw new HostError('AUTH_REVOKED');
    return database.transact({...scope,observedAt:Date.now()},{...plan,reads:[...plan.reads,...(!test?[{name:names[0]!,table:'auth_sessions' as const,where:{id:actor.scope.session!.id}}]:[{name:names[4]!,table:'nodes' as const,where:{id:test.executionIdentity.host.id}}]),{name:names[1]!,table:'memberships',where:{id:actor.scope.actor}},{name:names[2]!,table:'devices',where:{id:actor.scope.device}},{name:names[3]!,table:'tenants',where:{id:actor.scope.tenant}}],apply:(rows,time)=>{
      const one=(name:string):StoredEntity|undefined=>rows.get(name)?.[0],session=one(names[0]!),member=one(names[1]!),device=one(names[2]!),tenant=one(names[3]!);
      // A queueing adapter may have received observedAt before waiting. The
      // caller's earlier observation cannot extend a fresh UV at commit.
      const current=Math.max(time,Date.now());
      if(!test&&(!session||session.state!=='active'||session.user_id!==actor.scope.actor||session.device_id!==actor.scope.device||session.refresh_generation!==actor.scope.session!.generation||session.strong_auth_at!==actor.strongAuthAt||Number(session.expires_at)<=current||!plan.readOnly&&actor.strongAuthAt+300000<=current||session.device_generation!==device?.credential_generation)||actor.strongAuthAt>current||member?.status!=='active'||member.role!=='owner'||device?.user_id!==actor.scope.actor||device.revoked_at!==null||tenant?.status!=='active'||tenant.quarantined!==false||tenant.authority_id!==authorityId||tenant.authority_epoch!==authorityEpoch)throw new HostError('AUTH_REVOKED');
      if(test){const expected=test.executionIdentity,host=one(names[4]!);
        if(device.credential_generation!==expected.deviceGeneration||!host||host.owner_id!==actor.scope.actor||host.revoked_at!==null||host.draining!==false||hostEnrollmentNeedsReauthorization(host)||host.generation!==expected.host.generation||host.resource_fence!==expected.host.resourceFence||host.enrollment_public_key!==expected.host.publicKey||host.enrollment_key!==expected.host.fingerprint||host.trust_profile!==expected.host.trustProfile)throw new HostError('AUTH_REVOKED');
        const result:unknown=test.assertCurrent();if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}
      assertOriginal();return plan.apply(rows,time);
    }});
  }};
}
