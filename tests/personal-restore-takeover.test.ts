import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {rmSync} from "node:fs";
import {it,expect} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalOnboarding} from "../apps/gateway/src/adapters/sqlite/personal-onboarding.js";
import {PersonalOnboardingSource} from "../apps/gateway/src/adapters/sqlite/personal-onboarding-source.js";
import {PersonalAttention} from "../apps/gateway/src/adapters/sqlite/personal-attention.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalHumanRequests} from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import {quarantinePersonalWork} from "../apps/gateway/src/adapters/sqlite/personal-schema.js";
import {BackupRestrictionWitness} from "../apps/gateway/src/backup-cloud/restriction-witness.js";
const phrase="public fixture inner recovery phrase";
it("takeover retains crypto identity and history, starts new progress and witnesses subsequent revocation",async()=>{
 const root=mkdtempSync(join(tmpdir(),"anyvia-takeover-")),db=new Database(":memory:");let now=1_800_000_000_000;const vault=new PersonalVault(db,()=>now);
 let witness:BackupRestrictionWitness|null=null;
 const expected=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 try{
  await vault.initialize(phrase);const original=vault.status(),onboarding=new PersonalOnboarding(db,vault,new PersonalOnboardingSource(db,null,null,null));
  const reader={usesDatabase:(value:unknown)=>value===db,get:()=>{throw Error("not used by policy configuration");}},attention=new PersonalAttention(db,vault,reader,reader);
  const previousPolicy=attention.policy("unified");attention.savePolicy("unified",0,previousPolicy.rule,expected());
  onboarding.change(expected(),0,randomUUID(),{kind:"acknowledge_data",dataLocation:true,recoveryPhrase:true});
  const record=vault.saveRecord({spaceId:"unified",kind:"fact",semanticKey:"source",text:"retained private record",source:{namespace:"owner",eventId:"source",revision:1,actor:"owner",derivedFrom:[]},purposes:["reply"],validUntil:null,caseId:null});
  witness=new BackupRestrictionWitness(db,join(root,"old"));expect(witness.initialize().state).toBe("current");witness.close();
  quarantinePersonalWork(db);witness=new BackupRestrictionWitness(db,join(root,"new"));expect(witness.initialize().state).toBe("blocked");
  now+=2000;await expect(vault.acceptRestoredVault("incorrect recovery phrase",expected(),id=>witness!.establishRestoredBaseline(id))).rejects.toThrow("口令错误");expect(vault.status().restoreQuarantined).toBe(true);
  now+=2000;const accepted=await vault.acceptRestoredVault(phrase,expected(),id=>witness!.establishRestoredBaseline(id));
  expect(accepted.restoreQuarantined).toBe(false);expect(accepted.nodeId).toBe(original.nodeId);expect(vault.recordsByIds("unified",[record.id])[0]?.text).toBe(record.text);
  expect(onboarding.get().progress).toBeNull();expect(db.prepare("SELECT id FROM personal_objects WHERE id='onboarding:owner'").get()).toBeTruthy();
  expect(witness.status().state).toBe("current");
  vault.deleteOwnerRecord("unified",record.id,record.revision,expected());expect(witness.boundary().restrictionSequence).toBeGreaterThan(0);
  const policy=attention.policy("unified");expect(attention.savePolicy("unified",policy.revision,policy.rule,expected()).quarantined).toBe(false);
  expect(db.prepare("SELECT count(*) n FROM personal_recovery_attention").get()).toEqual({n:1});
  expect(onboarding.change(expected(),0,randomUUID(),{kind:"acknowledge_data",dataLocation:true,recoveryPhrase:true}).progress?.revision).toBe(1);
 }finally{witness?.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("successive takeovers start independent reminders and onboarding even without a source policy",async()=>{
 const root=mkdtempSync(join(tmpdir(),"anyvia-repeat-takeover-")),db=new Database(":memory:");let now=1_900_000_000_000;const vault=new PersonalVault(db,()=>now);let witness:BackupRestrictionWitness|null=null;
 const expected=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 try{await vault.initialize(phrase);const cases=new PersonalCases(db,vault),obligations=cases.obligations(),human=new PersonalHumanRequests(db,vault),attention=new PersonalAttention(db,vault,human,obligations),onboarding=new PersonalOnboarding(db,vault,new PersonalOnboardingSource(db,null,null,null));
  for(let n=0;n<2;n++){
   witness?.close();quarantinePersonalWork(db);witness=new BackupRestrictionWitness(db,join(root,String(n)));witness.initialize();now+=5000;
   await vault.acceptRestoredVault(phrase,expected(),id=>witness!.establishRestoredBaseline(id));expect(onboarding.get().progress).toBeNull();
   const c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"target reminder",expectations:[],hardConstraints:[]},"owner",expected());
   const o=obligations.create({clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:"unified",kind:"question",statement:"new target question",sourceText:"new source",responsible:{kind:"external",label:"Agent"},dueAt:null},"owner",expected());
   const policy=attention.policy("unified");attention.savePolicy("unified",policy.revision,{...policy.rule,enabled:true},expected());expect(attention.processBatch().error).toBeNull();expect(attention.list("unified").items.find(item=>item.sourceId===o.id)).toMatchObject({reason:"eligible",delivery:"available_in_app"});
   onboarding.change(expected(),0,randomUUID(),{kind:"acknowledge_data",dataLocation:true,recoveryPhrase:true});
  }
  attention.dispose();
 }finally{witness?.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
