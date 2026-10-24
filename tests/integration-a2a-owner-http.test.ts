import {it,expect,vi} from 'vitest';
import {personalIntegrationOwnerHttp} from '../apps/gateway/src/gateway/personal-integration-owner-http.js';
import type {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import type {IncomingMessage} from 'node:http';

// Parser/BFF fixture only; the synthetic runtime records reachability. Actual
// Original authority/secret preparation is tested with SQLite separately.
const body=()=>({action:'integration.a2a.prepare',expected:{nodeId:'PUBLIC-node',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0},csrf:'PUBLIC-csrf',input:{id:'PUBLIC-credential-prepare',clientId:'PUBLIC-client',name:'PUBLIC test',connectionId:'PUBLIC-connection',workspaceId:'native/真实/workspace',publicKey:{kty:'EC',crv:'P-256',x:'a'.repeat(43),y:'b'.repeat(43)},operations:['task.get'],budget:{},commandTtlMs:30000,expiresAt:1792648860000}});
const context=()=>{const ownerIntegration=vi.fn(async()=>{});return{ownerIntegration,request:{headers:{}}as IncomingMessage,bearer:'PUBLIC-fixture-bearer',origin:'http://localhost:18790',owner:vi.fn(),reply:vi.fn(),service:{ownerIntegration}as unknown as PersonalExecutionRuntime};};
it('keeps the Native opaque workspace ID on the original Owner command route',async()=>{
 const c=context();expect(await personalIntegrationOwnerHttp(body(),c)).toBe(true);expect(c.ownerIntegration).toHaveBeenCalledOnce();expect(c.ownerIntegration.mock.calls[0]).toBeDefined();
 const received=c.ownerIntegration.mock.calls as unknown as unknown[][];expect(received[0]![5]).toMatchObject({action:'a2a.prepare',input:{workspaceId:'native/真实/workspace'}});
});
it.each(['private-key','client-selected-endpoint','client-selected-state','unsupported-activation']as const)('rejects %s before Original mutation',async mode=>{
 const b:Record<string,unknown>=body(),i=b.input as Record<string,unknown>,c=context();
 if(mode==='private-key')(i.publicKey as Record<string,unknown>).d='PUBLIC-private-material';
 if(mode==='client-selected-endpoint')i.endpoint='https://foreign.invalid/v3/a2a';
 if(mode==='client-selected-state')i.state='active';
 if(mode==='unsupported-activation')b.action='integration.a2a.activate';
 await expect(personalIntegrationOwnerHttp(b,c)).rejects.toThrow();expect(c.ownerIntegration).not.toHaveBeenCalled();
});
