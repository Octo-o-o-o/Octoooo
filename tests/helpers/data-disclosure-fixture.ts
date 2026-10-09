import {randomUUID} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalVault} from "../../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalDataAccess} from "../../apps/gateway/src/adapters/sqlite/personal-data-access.js";
import type {PersonalDispatch,DispatchGrantInput} from "../../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
/** Explicit test setup using the actual data ledger; never an HTTP authorization injector. */
export function authorizeFixtureDisclosure(db:Database.Database,vault:PersonalVault,dispatch:PersonalDispatch,recordId:string,expiresAt:number,host:{hostId:string;connectionId:string;sessionId:string},maxCostMicros:number){
 const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
 const c=new PersonalCases(db,vault).create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Public isolated disclosure fixture",expectations:[],hardConstraints:[]},"owner",expected);
 const record=vault.recordsByIds("unified",[recordId])[0]!;
 const data=new PersonalDataAccess(db,vault,{resolve(id){if(!["anyvia.local.compiler","fixture-recipient"].includes(id))throw new Error("Unregistered fixture principal");return {id,revision:1,locality:"local",providerId:"fixture",installationId:"fixture",hostKeyId:"fixture",...host,audience:"fixture"};}});dispatch.attachDataAccess(data);
 const common={spaceId:"unified",caseId:c.id,processingPurpose:"reply",recordRevisions:{[recordId]:record.revision},fields:["text"] as ["text"],expiresAt,maxUses:4,maxBytes:100000};
 const p=data.create({...common,clientId:randomUUID(),kind:"processor_read",principalId:"anyvia.local.compiler"},expected),r=data.create({...common,clientId:randomUUID(),kind:"recipient_disclosure",principalId:"fixture-recipient"},expected);
 const context=data.compile({clientId:randomUUID(),spaceId:"unified",caseId:c.id,processingPurpose:"reply",recordRevisions:common.recordRevisions,fields:common.fields,expiresAt,maxBytes:10000,processorGrantId:p.id,disclosureGrantId:r.id,recipientId:"fixture-recipient"},expected);
 const payload={version:1,purpose:"reply",records:[{id:record.id,revision:record.revision,values:{text:record.text}}]};
 const grantInput:DispatchGrantInput={...host,nativeRequestId:null,spaceId:"unified",purpose:"reply",recordIds:[recordId],parameterDigest:context.digest,expiresAt,maxCalls:1,maxCostMicros,costUnit:"unit",dataBinding:{contextId:context.id},caseBinding:{caseId:c.id,spaceId:"unified",controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision}};
 return {data,payload,grantInput};
}
