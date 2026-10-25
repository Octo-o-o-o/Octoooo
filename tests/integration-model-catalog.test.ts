import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {decodeIntegrationModelRoute,verifyIntegrationModelRoute,integrationModelFamilyFromEndpoint,type IntegrationModelRoute} from '../protocol/src/integration-model-catalog.js';
const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).modelRoute as {ready:IntegrationModelRoute;unavailable:IntegrationModelRoute;verifyAt:number};
const expected=()=>({instanceId:f.ready.instanceId,instanceFingerprint:f.ready.instanceFingerprint,target:structuredClone(f.ready.target)});
it('reads the full exact receiver/target and honest unavailable state without a raw model config',()=>{
  expect(verifyIntegrationModelRoute(f.ready,expected(),f.verifyAt)).toEqual(f.ready);expect(verifyIntegrationModelRoute(f.unavailable,expected(),f.verifyAt)).toEqual(f.unavailable);
  expect(()=>decodeIntegrationModelRoute({...f.ready,apiKey:'PUBLIC-forbidden'})).toThrow('INVALID_REQUEST');
});
it('classifies only the actual configured direct API hostname and never a catalogue label or proxy guess',()=>{
  const binding='a'.repeat(64);expect(integrationModelFamilyFromEndpoint({engine:'direct',protocol:'https:',hostname:'api.deepseek.com',endpointBinding:binding}).modelFamily).toBe('deepseek');
  for(const hostname of ['api.deepseek.com.invalid','deepseek.invalid','localhost'])expect(integrationModelFamilyFromEndpoint({engine:'direct',protocol:'https:',hostname,endpointBinding:binding}).modelFamily).toBe('unknown');
  expect(integrationModelFamilyFromEndpoint({engine:'proxy',protocol:'https:',hostname:'api.deepseek.com',endpointBinding:binding}).modelFamily).toBe('unknown');
  expect(integrationModelFamilyFromEndpoint({engine:'direct',protocol:'http:',hostname:'api.deepseek.com',endpointBinding:binding}).modelFamily).toBe('unknown');
});
it('does not trust another workspace/account/agent/model or a stale native observation',()=>{
  for(const field of ['id','canonicalIdentity','agentId','accountId','modelId']as const){const target=expected();target.target[field]+='x';expect(()=>verifyIntegrationModelRoute(f.ready,target,f.verifyAt)).toThrow('AUTH_REVOKED');}
  expect(()=>verifyIntegrationModelRoute({...f.ready,observedAt:f.verifyAt-30001},expected(),f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationModelRoute({...f.ready,instanceId:'PUBLIC-wrong-native'},expected(),f.verifyAt)).toThrow('AUTH_REVOKED');
});
it('requires family endpoint evidence from the same receiver routing snapshot',()=>{
  const value=structuredClone(f.ready);if(value.receiver?.binding.kind!=='native_model'||value.familyEvidence.kind!=='native_exact_endpoint')throw Error('PUBLIC exact model');
  value.familyEvidence.endpointBinding='b'.repeat(64);expect(()=>verifyIntegrationModelRoute(value,expected(),f.verifyAt)).toThrow('AUTH_REVOKED');
  value.familyEvidence.endpointBinding=value.receiver.binding.target.endpointBinding;value.receiver.binding.target.engine='proxy';expect(()=>verifyIntegrationModelRoute(value,expected(),f.verifyAt)).toThrow('AUTH_REVOKED');
  value.receiver.binding.target.engine='direct';value.receiver.uses=['read'];expect(()=>verifyIntegrationModelRoute(value,expected(),f.verifyAt)).toThrow('AUTH_REVOKED');
});
