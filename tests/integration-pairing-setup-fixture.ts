import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {PersonalIntegrationPairingSetups,type IntegrationPairingPlacement} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import type {IntegrationPairingInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

/** Real isolated Original/Execution stores and link/permission/metadata path.
 * Host key, Native manifest and Recovery hook are fixtures. No Native calls,
 * physical UV, real Recovery or product/joint acceptance is asserted. */
export async function setupFixture(){
  const f=await operationAuthFixture();try{
    const host=generateKeyPairSync('ed25519');
    await f.ex.database.transact(f.actor.scope,{reads:[{name:'node',table:'nodes',where:{id:f.refs.nodeId}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),enrollment_public_key:host.publicKey.export({type:'spki',format:'pem'}).toString(),enrollment_key:integrationKeyFingerprint(host.publicKey)}}]};}});
    const placement=new PersonalIntegrationPairingPlacement(f.ex.database,f.identities,'default',f.now),make=(port:IntegrationPairingPlacement=placement)=>new PersonalIntegrationPairingSetups(f.db,f.vault,f.dispatch,f.application.permissions,f.identities,port,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now,f.application.intents);
    const input:IntegrationPairingInput={operationId:randomUUID(),hostId:f.refs.nodeId,manifest:structuredClone(f.connection.manifest),instancePublicKey:f.nativeKeys.publicKey.export({type:'spki',format:'pem'}).toString(),confirmedInstanceFingerprint:f.connection.manifest.instanceFingerprint,workspaceId:f.connection.manifest.workspaces[0]!.id,namespaceIds:[],operations:['task.get'],receivers:[],purposes:['user-request'],grantExpiresAt:fixtureTime+3600000,maxCalls:2,maxCostMicros:0};
    const grantCount=()=>f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get()as {n:number};
    return{...f,host,placement,make,input,grantCount};
  }catch(error){await f.close();throw error;}
}
