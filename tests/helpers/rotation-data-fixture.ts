import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {PersonalVault} from "../../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalDispatch} from "../../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import {PersonalDataAccess} from "../../apps/gateway/src/adapters/sqlite/personal-data-access.js";
import type {DataPrincipal,DataGrantInput,DataCompileInput} from "../../apps/gateway/src/adapters/sqlite/data-access-types.js";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
export async function rotationDataFixture(database?:Database.Database) {
  const db=database??new Database(":memory:");let now=1_900_000_000_000;
  const vault=new PersonalVault(db,()=>now);await vault.initialize("public-data-ledger-fixture");
  const boundary=():PersonalWriteBoundary=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
  const cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Public bounded data delivery",expectations:[],hardConstraints:[]},"owner",boundary());
  const candidate=vault.saveRecord({spaceId:"unified",caseId:c.id,kind:"fact",semanticKey:"public-label",text:"PRIVATE calendar text must not leak through label-only grant",purposes:["delivery"],validUntil:null,source:{namespace:"data-fixture",eventId:randomUUID(),revision:1,actor:"owner",derivedFrom:[]}}),record=vault.confirmRecord("unified",candidate.id,1);
  const principal=(id:string,locality:"local"|"remote"):DataPrincipal=>({id,revision:1,locality,providerId:"synthetic-provider",installationId:"synthetic-installation",hostKeyId:"synthetic-key",hostId:"synthetic-host",connectionId:"synthetic-connection",sessionId:"synthetic-session",audience:"personal-data"});
  const identities=new Map([['anyvia.local.compiler',principal('anyvia.local.compiler','local')],['recipient',principal('recipient','remote')],['remote-processor',principal('remote-processor','remote')]]);
  const data=new PersonalDataAccess(db,vault,{resolve(id){const p=identities.get(id);if(!p)throw new Error("unregistered identity");return p;}}),dispatch=new PersonalDispatch(db,vault,()=>now);dispatch.attachDataAccess(data);
  const input=(kind:DataGrantInput['kind'],patch:Partial<DataGrantInput>={}):DataGrantInput=>({clientId:randomUUID(),kind,spaceId:"unified",caseId:c.id,principalId:kind==="processor_read"?"anyvia.local.compiler":"recipient",processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:now+60000,maxUses:4,maxBytes:100000,...patch});
  const processor=data.create(input("processor_read"),boundary()),disclosure=data.create(input("recipient_disclosure"),boundary());
  const compile=(patch:Partial<DataCompileInput>={}):DataCompileInput=>({clientId:randomUUID(),spaceId:"unified",caseId:c.id,processorGrantId:processor.id,disclosureGrantId:disclosure.id,recipientId:"recipient",processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:now+50000,maxBytes:10000,...patch});
  return {db,vault,cases,c,record,data,dispatch,identities,boundary,input,processor,disclosure,compile,advance:(ms:number)=>{now+=ms;},close:()=>{vault.dispose();db.close();}};
}

