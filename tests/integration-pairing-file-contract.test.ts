import {createPublicKey,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {decodeHostIntegrationPairingFile,verifyHostIntegrationPairingFile} from '../protocol/src/host-integration-pairing-file.js';
import {decodeHostIntegrationPairingProposal} from '../protocol/src/host-integration-pairing.js';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';

it('verifies actual public setup golden signatures and strict placement without extending the Native invite',()=>{
  const fixture=JSON.parse(readFileSync(new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),'utf8')),file=fixture.file,issuer=file.proposal.body.gatewayIssuers[0],keys=new Map([[issuer.kid,createPublicKey(issuer.publicKey)]]);
  expect(verifyHostIntegrationPairingFile(file,keys)).toEqual(file);expect(decodeHostIntegrationPairingProposal(fixture.proposal)).toEqual(fixture.proposal);expect(JSON.stringify(file)).not.toContain('PRIVATE KEY');
  expect(()=>verifyHostIntegrationPairingFile({...file,placement:{...file.placement,checkoutId:'PUBLIC-foreign-checkout'}},keys)).toThrow('AUTH_REVOKED');expect(()=>verifyHostIntegrationPairingFile(file,new Map([[issuer.kid,generateKeyPairSync('ed25519').publicKey]]))).toThrow('AUTH_REVOKED');
  for(const value of [{...file,format:'anyvia.host.integration-pairing-file/2'},{...file,command:'task.create'},{...file,placement:{...file.placement,nodeGeneration:'01'}},{...file,placement:{...file.placement,connectionId:'PUBLIC-foreign-connection'}}])expect(()=>decodeHostIntegrationPairingFile(value)).toThrow();
  const response={kind:'pairing_prepared',setupId:file.proposal.body.inviteId,operationId:'PUBLIC-setup-operation',connectionId:file.placement.connectionId,hostId:file.proposal.body.hostId,instanceId:file.proposal.body.octodeskInstanceId,state:'proposed',grantExpiresAt:file.proposal.body.maxGrantExpiresAt,fileName:'anyvia-octodesk-PUBLIC-invite.json',file};
  expect(validOwnerHttpContract('personal-execution',response)).toBe(true);expect(validOwnerHttpContract('personal-execution',{...response,executionAuthorized:true})).toBe(false);
});
