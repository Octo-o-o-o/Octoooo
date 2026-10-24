import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {memoryPrivateFixtures} from '../scripts/integration-memory-private-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {signIntegrationMemoryPrivatePage,type IntegrationMemoryPrivatePoll,type IntegrationMemoryPrivatePage} from '@anyvia/contracts/integration-memory-private-exchange';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';

/** Public synthetic Native/Source wire only. SQLite is real; no installed
 * Native, Source permission, engine, model or joint acceptance is implied. */
export function memoryHostFixture(now=1792648800000){
  const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),schema=golden.schemaDigest as string;
  // Use the actual checked-in wire vector for its captured clock; explicit
  // alternate-clock tests still exercise the authoritative fixture generator.
  const f:ReturnType<typeof memoryPrivateFixtures>=now===golden.memoryPrivate.now?structuredClone(golden.memoryPrivate):memoryPrivateFixtures(schema,now),bundle=f.uses.find(use=>use.use==='model_send')!.bundles[0]!,request=bundle.request,binding:IntegrationConnectionBinding={connectionId:request.connectionId,connectionEpoch:request.connectionEpoch,tenantId:request.tenantId,actorId:request.actorId,deviceId:request.deviceId,hostId:request.hostId,instanceId:request.octodeskInstanceId,instanceFingerprint:f.poll.producer.kind==='native_instance'?f.poll.producer.instanceFingerprint:'invalid-fixture',authorityEpoch:'2',workspaceIdentities:{}};
  const page=(poll:IntegrationMemoryPrivatePoll,entries:IntegrationMemoryPrivatePage['entries'])=>signIntegrationMemoryPrivatePage({format:'anyvia.integration.memory-source-page/2',contractVersion:request.contractVersion,schemaDigest:request.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,pollId:poll.pollId,nonce:poll.nonce,streamId:'PUBLIC-host-source-stream',streamEpoch:'1',from:poll.cursor?.sequence??'0',through:String(BigInt(poll.cursor?.sequence??'0')+BigInt(entries.length)),entries,more:false,producer:poll.producer,issuedAt:now,expiresAt:now+25000},memorySourceTransportFixtureKey('native'));
  return{...f,binding,request,response:bundle.response,ack:f.nativeAck,page,instanceKey:createPublicKey(memorySourceTransportFixtureKey('native'))};
}
