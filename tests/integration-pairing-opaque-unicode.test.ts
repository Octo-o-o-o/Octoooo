import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {decodeIntegrationCapabilities} from '@anyvia/contracts/integration';
import {integrationKeyFingerprint,integrationNamespaceIdentities} from '@anyvia/contracts/integration-digest';
import {PersonalIntegrationPairingSetups} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

it.each(['namespace','purpose']as const)('preserves a legal non-BMP %s through the actual Original pairing scope',async field=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const key=generateKeyPairSync('ed25519'),opaque='😀'.repeat(129),namespace={ownerSystem:'octodesk' as const,namespaceId:field==='namespace'?opaque:'opaque:PUBLIC/local',ownerKind:'local_user' as const,scopeLabel:'local' as const};
    await f.ex.database.transact(f.actor.scope,{reads:[{name:'node',table:'nodes',where:{id:f.refs.nodeId}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),enrollment_public_key:key.publicKey.export({type:'spki',format:'pem'}).toString(),enrollment_key:integrationKeyFingerprint(key.publicKey)}}]};}});
    const manifest=decodeIntegrationCapabilities({...f.connection.manifest,workspaces:[],namespaces:[namespace],capabilities:{...f.connection.manifest.capabilities,observe:['memory.query'],execute:[]}});
    expect(Array.from(opaque)).toHaveLength(129);expect(opaque.length).toBe(258);
    const domain=new PersonalIntegrationPairingSetups(f.db,f.vault,f.dispatch,f.application.permissions,f.identities,new PersonalIntegrationPairingPlacement(f.ex.database,f.identities,'default',f.now),{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now),value=await domain.prepare(f.actor,{operationId:randomUUID(),hostId:f.refs.nodeId,manifest,instancePublicKey:f.nativeKeys.publicKey.export({type:'spki',format:'pem'}).toString(),confirmedInstanceFingerprint:manifest.instanceFingerprint,workspaceId:null,namespaceIds:[namespace.namespaceId],operations:['memory.query'],receivers:[],purposes:[field==='purpose'?opaque:'user-request'],grantExpiresAt:fixtureTime+3600000,maxCalls:1,maxCostMicros:0});
    expect(value.scope.namespaces).toEqual([namespace]);expect(value.scope.purposes).toEqual([field==='purpose'?opaque:'user-request']);expect(Object.keys(integrationNamespaceIdentities([namespace]))[0]).toContain(namespace.namespaceId);expect(f.dispatch.inspectGrant(value.grantId!).integrationScope?.namespaces).toEqual([namespace]);
    const tooLong={...namespace,namespaceId:'😀'.repeat(257)};expect(()=>decodeIntegrationCapabilities({...manifest,namespaces:[tooLong]})).toThrow('INVALID_REQUEST');expect(()=>integrationNamespaceIdentities([tooLong])).toThrow('INVALID_REQUEST');
  }finally{await f.close();clock.mockRestore();}
});
