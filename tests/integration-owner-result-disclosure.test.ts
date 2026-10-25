import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationReceipt} from '@anyvia/contracts/integration';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));

// Real Original Vault/Dispatch/scope with explicit synthetic authentication
// and Execution read ports. This is no Native or physical WebAuthn evidence.
it.each(['current','grant-revoked','owner-rotated','foreign-receipt','tampered-body','new-connection-epoch','new-original-scope']as const)('Owner result final disclosure boundary: %s',async scenario=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await originalExecutionFixture();
 try{
  const application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities:{assertCurrent:()=>{},assert:async()=>{}},installationId:'fixture-gateway',signing:f.ex.signing.privateKey});
  const draft={...f.draft('PUBLIC-result-query'),operation:'task.get' as const,objectId:'PUBLIC/native/task',expectedRevision:'1',payload:{}},original=application.intents.stage(f.actor,draft),c=original.command;
  const result={kind:'health' as const,healthy:true,state:'active' as const,lastSeenAt:fixtureTime,reason:'PUBLIC protected result',pendingReceipts:0,recoverySequence:'1',deletionEpoch:'0',revocationEpoch:'0'};
  const receipt:IntegrationReceipt={...golden.receipt,contractVersion:c.contractVersion,schemaDigest:c.schemaDigest,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,operation:c.operation,payloadDigest:c.payloadDigest,executionState:'succeeded',result,resultDigest:integrationDigest(result),receivedAt:fixtureTime};
  let ownerCurrent=true;
  if(scenario==='new-connection-epoch'||scenario==='new-original-scope'){
   const originalConnection=application.intents.connectionMetadata.bind(application.intents);
   vi.spyOn(application.intents,'connectionMetadata').mockImplementation(id=>({...originalConnection(id),...(scenario==='new-connection-epoch'?{connectionEpoch:'2'}:{originalScopeRef:'PUBLIC-new-valid-scope'})}));
   // Explicitly model an otherwise valid CURRENT scope. If only the old
   // scope were retained, its own mismatch would reject before proving the
   // command/receipt disclosure fence. This port is synthetic, not migration evidence.
   vi.spyOn(application.permissions,'inspectTarget').mockImplementation(()=>{});
  }

  const runtime={identity:{tenant:f.scope.tenant},ownerFence:()=>()=>{if(!ownerCurrent)throw Error('PUBLIC Owner rotated');},run:async(action:()=>Promise<void>)=>action(),sessions:{authenticate:async()=>({}),csrf:()=>{}},identities:{actor:async()=>f.actor,assertCurrent:()=>{}},commands:{operation:async()=>{await Promise.resolve();if(scenario==='grant-revoked')f.dispatch.revokeOwnerGrant(f.grant.id,f.grant.revision,f.expected);if(scenario==='owner-rotated')ownerCurrent=false;if(scenario==='foreign-receipt')receipt.connectionId='PUBLIC-other-connection';if(scenario==='tampered-body')result.reason='PUBLIC changed after digest';return receipt;}},intents:application.intents,permissions:application.permissions,personal:f.vault,personalDb:f.db,dispatch:f.dispatch,lifecycle:{assertCurrent:()=>{}},writer:{assertCurrent:()=>{}}}as unknown as PersonalExecutionRuntime;
  const deliver=vi.fn(),request={action:'operation.result' as const,connectionId:draft.connectionId,operationId:draft.operationId};
  const promise=PersonalExecutionRuntime.prototype.ownerIntegration.call(runtime,'PUBLIC-session','PUBLIC-csrf','http://localhost',f.expected,undefined,request,deliver);
  if(scenario==='current'){
   await promise;expect(deliver).toHaveBeenCalledOnce();const body=deliver.mock.calls[0]![0];expect(body.receipt.result).toEqual(result);expect(validOwnerHttpContract('personal-execution',body)).toBe(true);
   const input={...request,action:'integration.operation.result'};expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',body,JSON.stringify(input))).toBe(true);
   expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',body,JSON.stringify({...input,connectionId:'PUBLIC-other'}))).toBe(false);
  }else{await expect(promise).rejects.toThrow();expect(deliver).not.toHaveBeenCalled();expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:1});}
 }finally{await f.close();clock.mockRestore();}
});
