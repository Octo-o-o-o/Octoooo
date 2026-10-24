import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {integrationStrongAuthenticationFixtures} from '../scripts/integration-strong-auth-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationStrongPage,signIntegrationStrongAck,type IntegrationStrongPoll,type IntegrationStrongPage} from '@anyvia/contracts/integration-strong-auth';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';
/** Synthetic signed Native, real carrier SQLite; no real user UV or Native execution. */
export function strongHostFixture(now=1792648800000){
 const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
 const f=integrationStrongAuthenticationFixtures(golden.schemaDigest,now,golden.requests),v=f.cases[0]!,request=v.request,response=v.response,m=request.ownerMapping;
 const binding:IntegrationConnectionBinding={connectionId:request.connectionId,connectionEpoch:request.connectionEpoch,...m.remote,instanceId:m.native.instanceId,instanceFingerprint:m.native.fingerprint,authorityEpoch:'1',workspaceIdentities:{}};
 const poll:IntegrationStrongPoll={format:'octodesk.native.strong-poll/1',contractVersion:request.contractVersion,schemaDigest:request.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,pollId:'PUBLIC-strong-poll',nonce:Buffer.alloc(32,3).toString('base64url'),cursor:null,limit:8};
 const page=(p:IntegrationStrongPoll,entries:IntegrationStrongPage['entries'])=>signIntegrationStrongPage({format:'octodesk.native.strong-page/1',contractVersion:request.contractVersion,schemaDigest:request.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,instanceId:binding.instanceId,instanceFingerprint:binding.instanceFingerprint,pollId:p.pollId,nonce:p.nonce,streamId:'PUBLIC-strong-stream',streamEpoch:'1',from:p.cursor?.sequence??'0',through:String(BigInt(p.cursor?.sequence??'0')+BigInt(entries.length)),entries,more:false,issuedAt:now,expiresAt:now+25000},memorySourceTransportFixtureKey('native'));
 const ack=signIntegrationStrongAck({format:'octodesk.native.strong-ack/1',contractVersion:request.contractVersion,schemaDigest:request.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,nativeChallengeId:request.nativeChallengeId,requestDigest:integrationDigest(request),responseDigest:integrationDigest(response),instanceId:binding.instanceId,instanceFingerprint:binding.instanceFingerprint,persistedAt:now+2500},memorySourceTransportFixtureKey('native'));
 return{now,binding,request,response,ack,page,poll,instanceKey:createPublicKey(memorySourceTransportFixtureKey('native'))};
}
