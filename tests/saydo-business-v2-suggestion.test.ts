import {randomUUID} from 'node:crypto';
import {expect,test} from 'vitest';
import {SaydoBusinessClient} from '../apps/gateway/src/adapters/saydo/business-v2-client.js';
import {personalBusinessHelloSchema,PERSONAL_CONTEXT_BUSINESS_SCHEMA_DIGEST} from '../apps/gateway/src/adapters/saydo/business-v2-contracts.js';
import type {PersonalContextWindowsTransport} from '../apps/gateway/src/adapters/saydo/windows-transport.js';
// 旧候选 digest 来自替换前 Source canonical v2 request/suggest 的 v1 Effect schema。
const previousDigest='sha256:bb8d5af246017d3f611798455824dfe44a653ddabea0f921351bda1b825789a0';
test('v2 source suggestion requires precise new schema negotiation; prior owner-assertion digest closes without business',async()=>{
 const identity={installationId:randomUUID(),nodeId:randomUUID(),connectionId:randomUUID(),connectionEpoch:1,peerInstallationId:randomUUID(),registrationId:randomUUID(),registrationRevision:1};let message:unknown,closed=0,sends=0;
 const transport={async close(){closed++;},async send<T>(schema:{parse(v:unknown):T},value:T,writer:(write:()=>void)=>void){writer(()=>{message=schema.parse(value);sends++;});},async receive<T>(schema:{parse(v:unknown):T}):Promise<T>{return schema.parse({...personalBusinessHelloSchema.parse(message),type:'negotiated',schemaDigest:previousDigest});}};
 expect(PERSONAL_CONTEXT_BUSINESS_SCHEMA_DIGEST).not.toBe(previousDigest);const client=new SaydoBusinessClient(transport as unknown as PersonalContextWindowsTransport,identity,()=>{});await expect(client.negotiate(write=>write())).rejects.toThrow('negotiation_mismatch');expect(closed).toBe(1);expect(sends).toBe(1);
 await expect(client.request({method:'operation/status',query:{protocol:'anyvia-saydo-personal-context/1',method:'operation/status',operationId:randomUUID(),payloadDigest:'sha256:'+'a'.repeat(64),originalMethod:'request/respond',boundary:{...identity,authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}}} as never,write=>write())).rejects.toThrow('session_unavailable');expect(sends).toBe(1);
});
