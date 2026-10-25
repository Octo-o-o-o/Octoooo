import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {PersonalIntegrationOperationAuthentication} from '../apps/gateway/src/adapters/sqlite/personal-integration-operation-auth.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {PersonalDecisionSessions} from '../apps/gateway/src/adapters/sqlite/personal-decision-sessions.js';
import {PersonalWebAuthn} from '../apps/gateway/src/adapters/sqlite/personal-webauthn.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {syntheticAuthenticator} from './helpers/webauthn-authenticator-fixture.js';

/** Actual Original key store/WebAuthn cryptography/domain challenge/link/
 * Dispatch+Execution. Software authenticator and Native/directory facts are
 * explicit fixtures; physical UV, Native handler, RA and joint are NOT_RUN. */
export async function operationAuthFixture(){
  let time=fixtureTime,fingerprint='PUBLIC operation auth Owner',freshHook:()=>Promise<void>=async()=>{};
  const f=await originalExecutionFixture(fixtureTime,['session.bind'],()=>time);
  try{
    await f.ex.database.transact(f.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:fixtureTime}}]};}});
    const identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=>fingerprint,()=>time,f.dispatch,()=>freshHook()),session={tenant:f.scope.tenant,actor:f.scope.actor,device:f.scope.device!,csrf:'PUBLIC operation UV fixture',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
    await identities.link(session,f.expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0});
    const actor=await identities.actor(session,f.expected,'PUBLIC-original-UV-operation'),application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey});
    const sessions=new PersonalDecisionSessions(f.db,f.vault,()=>fingerprint),origin='https://integration-uv.invalid',rpId='integration-uv.invalid',auth=new PersonalWebAuthn(f.db,f.vault,sessions,{usesDatabase:db=>db===f.db,stepUpTarget:()=>{throw Error('No Human fixture target');}},{origin,rpId});
    const domain=new PersonalIntegrationOperationAuthentication(f.db,f.vault,f.dispatch,identities,application.intents,application.permissions,()=>auth,()=>time);auth.attachIntegrationTargets(domain);application.permissions.attachStrongAuthentication(domain,f.db);
    const cookie='anyvia_decision='+sessions.mint(f.expected).secret,asOwner=<T>(action:()=>T)=>sessions.run(cookie,action),device=syntheticAuthenticator();
    const credential=await asOwner(async()=>{const p=await auth.beginRegistration('PUBLIC software UV fixture',f.expected);return auth.finishRegistration(p.ceremonyId,device.registration(p.options.challenge,origin,rpId),'PUBLIC original Execution bridge fixture',f.expected);});
    const draft=(id:string):IntegrationDraft=>({...f.draft(id),operation:'session.bind',objectId:'PUBLIC-native-session',payload:{nativeSessionId:'PUBLIC-native-session',target:f.connection.manifest.workspaces[0]!,strongAuthRef:'PUBLIC server replaces placeholder'}});
    const prepare=(id:string)=>asOwner(()=>domain.prepare(actor,draft(id)));
    const prove=(p:Awaited<ReturnType<typeof prepare>>)=>asOwner(async()=>{const begin=await auth.beginOperation('integration_command',p.target.spaceId,p.challengeId,f.expected);return auth.finishOperation(begin.ceremonyId,device.assertion(begin.options.challenge,origin,rpId),f.expected);});
    const confirm=(p:Awaited<ReturnType<typeof prepare>>,proof:string)=>asOwner(()=>domain.confirm(actor,p.challengeId,proof));
    return{...f,identities,actor,application,sessions,auth,domain,asOwner,device,credential,origin,rpId,draft,prepare,prove,confirm,advance:(ms:number)=>{time+=ms;},now:()=>time,rotateOwner:()=>{fingerprint='PUBLIC rotated operation Owner';},freshHook:(hook:()=>Promise<void>)=>{freshHook=hook;}};
  }catch(error){await f.close();throw error;}
}
