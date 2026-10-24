import {expect,it} from 'vitest';
import {createPublicKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {decodeIntegrationCommand,decodeIntegrationReceipt} from '../protocol/src/integration.js';
import {decodeIntegrationMemoryCompilerState,verifyIntegrationMemoryCompilerState,type IntegrationMemoryCompilerState,type IntegrationMemoryCompilerExpected} from '../protocol/src/integration-memory-compiler.js';
import {integrationHistoryValidator,readIntegrationHistoryArchive} from '../protocol/src/integration-history-runtime.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {integrationDigest} from '../protocol/src/integration-digest.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const f=golden.memoryCompiler as {active:IntegrationMemoryCompilerState;revoked:IntegrationMemoryCompilerState;expected:IntegrationMemoryCompilerExpected;publicKey:string;observation:{requestStartedAt:number;responseReceivedAt:number;monotonicElapsedMs:number};negativeStates:Array<{reason:string;state:IntegrationMemoryCompilerState}>};
const key=()=>createPublicKey(f.publicKey);
it('preserves actual compiler/Source/receiver IDs and revisions in active and revoked original Native observations',()=>{
  expect(verifyIntegrationMemoryCompilerState(f.active,f.expected,key(),f.observation)).toEqual(f.active);
  expect(verifyIntegrationMemoryCompilerState(f.revoked,f.expected,key(),f.observation)).toEqual(f.revoked);
  expect(f.revoked.registration).toBeNull();expect(f.revoked.recipientBindingDigest).toBeNull();expect(BigInt(f.revoked.compilerRegistrationRevision)).toBe(BigInt(f.active.compilerRegistrationRevision)+1n);
  const command=golden.requests.find((v:{operation:string})=>v.operation==='memory.compilerGet');expect(decodeIntegrationCommand(command)).toEqual(command);
  const result={kind:'memory_compiler',compiler:f.active};
  expect(decodeIntegrationReceipt({...golden.receipt,operation:command.operation,operationId:command.operationId,payloadDigest:command.payloadDigest,executionState:'succeeded',result,resultDigest:integrationDigest(result)}).result).toEqual(result);
});
it('rejects all signed substitutions, stale observations, key revocation and receiver/purpose drift',()=>{
  expect(f.negativeStates.length).toBeGreaterThanOrEqual(15);
  for(const negative of f.negativeStates)expect(()=>verifyIntegrationMemoryCompilerState(negative.state,f.expected,key(),f.observation),negative.reason).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryCompilerState(f.active,{...f.expected,receiver:{...f.expected.receiver,enabled:false}},key(),f.observation)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryCompilerState(f.active,f.expected,createPublicKey(memorySourceTransportFixtureKey('cloud')),f.observation)).toThrow('AUTH_REVOKED');
});
it('fails closed on exhausted/invalid wall and monotonic observations',()=>{
  for(const observation of [{...f.observation,monotonicElapsedMs:30000},{...f.observation,monotonicElapsedMs:-1},{...f.observation,monotonicElapsedMs:NaN},{...f.observation,responseReceivedAt:f.observation.requestStartedAt-1},{...f.observation,responseReceivedAt:f.active.expiresAt-5000}])expect(()=>verifyIntegrationMemoryCompilerState(f.active,f.expected,key(),observation)).toThrow('AUTH_REVOKED');
});
it('retains strict decoder boundaries and never accepts a registration attached to revoked state',()=>{
  expect(()=>decodeIntegrationMemoryCompilerState({...f.active,inventedApproval:true})).toThrow('INVALID_REQUEST');
  expect(()=>decodeIntegrationMemoryCompilerState({...f.revoked,registration:f.active.registration})).toThrow('INVALID_REQUEST');
  expect(()=>decodeIntegrationMemoryCompilerState({...f.revoked,compilerRegistrationId:undefined})).toThrow();
  expect(()=>decodeIntegrationMemoryCompilerState({...f.active,contractVersion:'1.17.0'})).toThrow('INVALID_REQUEST');
  expect(()=>verifyIntegrationMemoryCompilerState({...f.active,signature:f.revoked.signature},f.expected,key(),f.observation)).toThrow('AUTH_REVOKED');
});
it('keeps the actual 1.17 decoder strict and rejects compilerGet even if a caller substitutes old version/schema pins',()=>{
  const old=readIntegrationHistoryArchive('1.17.0'),validator=integrationHistoryValidator('1.17.0','command')!,command=golden.requests.find((v:{operation:string})=>v.operation==='memory.compilerGet');
  expect(validator.validate({...command,contractVersion:'1.17.0',schemaDigest:old.manifest.schemaDigest})).toBe(false);
  const original=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.17.0/golden.json',import.meta.url),'utf8'));
  for(const value of original.requests)expect(validator.validate(value)).toBe(true);
});
