import {PersonalConnectionTrials} from "../apps/gateway/src/adapters/sqlite/personal-connection-trials.js";
import {PersonalDispatch} from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {expect,it} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalConnections} from "../apps/gateway/src/adapters/sqlite/personal-connections.js";
import {PersonalOnboarding} from "../apps/gateway/src/adapters/sqlite/personal-onboarding.js";
import {PersonalOnboardingSource} from "../apps/gateway/src/adapters/sqlite/personal-onboarding-source.js";
import {acpProfiles} from "../apps/gateway/src/adapters/acp-control.js";
import type {ConnectionRuntimePort,TrustedConnectionProfile} from "../apps/gateway/src/modules/shared/connection-types.js";
/** Deny-only domain port: no external process, account, diagnostic or roundtrip success is simulated. */
it("UPGRADE.T07.859 configured ACP identity cannot borrow Codex identity or accept an unverified trial UUID",async()=>{
 const db=new Database(":memory:"),vault=new PersonalVault(db);await vault.initialize("public negative source fixture phrase");let calls=0;
 const profile:TrustedConnectionProfile={id:"public-deny-only-acp",provider:"generic-acp",hostId:"public-fixture-host",mode:"local_personal",experimental:true,binaryVersion:"not-executed",binarySHA256:"a".repeat(64),schemaDigest:"b".repeat(64)};
 const port:ConnectionRuntimePort={profile:()=>profile,diagnose:async()=>{calls++;throw Error("No external runtime in this negative test");},stop:async()=>{}};
 const connections=new PersonalConnections(db,vault,port),source=new PersonalOnboardingSource(db,connections,null,null),onboarding=new PersonalOnboarding(db,vault,source);
 try{const expected=()=>onboarding.get().expected!,c=connections.create({clientId:randomUUID(),spaceId:"unified",profileId:profile.id,label:"Public negative ACP fixture"},expected());
 expect(()=>source.select("codex",c.id,c.revision)).toThrow();
 const saved=onboarding.change(expected(),0,randomUUID(),{kind:"target",provider:"generic-acp",connectionId:c.id,connectionRevision:c.revision});expect(saved.evidence.currentRoundtrip).toBe(false);expect(saved.evidence.state).toBe("tool_isolation_unverified");
 expect(()=>onboarding.change(expected(),1,randomUUID(),{kind:"trial",trialId:randomUUID()})).toThrow();expect(onboarding.get().progress?.trialId).toBeNull();expect(onboarding.get().progress?.revision).toBe(1);expect(calls).toBe(0);
 }finally{connections.dispose();vault.dispose();db.close();}
});

it("UPGRADE.T07.861 trial pagination rejects a real orphaned metadata row rather than declaring empty history",async()=>{
 const db=new Database(":memory:"),vault=new PersonalVault(db);await vault.initialize("public trial metadata failure phrase");
 const profile:TrustedConnectionProfile={id:"public-deny-only-codex",provider:"codex",hostId:"public-fixture-host",mode:"local_personal",experimental:true,binaryVersion:"not-executed",binarySHA256:"a".repeat(64),schemaDigest:"b".repeat(64)};
 const denied=()=>{throw Error("No provider capability in negative metadata test");},connections=new PersonalConnections(db,vault,{profile:()=>profile,diagnose:async()=>denied(),stop:async()=>{}}),dispatch=new PersonalDispatch(db,vault),trials=new PersonalConnectionTrials(db,vault,connections,dispatch,{binding:denied,models:async()=>denied(),execute:async()=>denied(),observeTrial:async()=>denied()});
 try{const st=vault.status(),expected={nodeId:st.nodeId!,authorityEpoch:st.authorityEpoch,vaultGeneration:st.vaultGeneration,restrictionSequence:st.restrictionSequence},c=connections.create({clientId:randomUUID(),spaceId:"unified",profileId:profile.id,label:"Public metadata negative fixture"},expected);expect(trials.listForOnboarding("unified",c.id,expected)).toEqual({trials:[],nextCursor:null});
 const id=randomUUID();db.prepare("INSERT INTO personal_connection_trials(id,space_id,connection_id,object_id) VALUES(?,?,?,?)").run(id,"unified",c.id,"connection-trial:"+id);expect(()=>trials.listForOnboarding("unified",c.id,expected)).toThrow();
 }finally{connections.dispose();vault.dispose();db.close();}
});

it("antigravity-cli-acp profile registers ACP args and binds onboarding target without cross-provider spoofing",async()=>{
 expect(acpProfiles["antigravity-cli-acp"]).toEqual({args:["acp"],documentation:"https://antigravity.google/docs/cli/reference"});
 const db=new Database(":memory:"),vault=new PersonalVault(db);await vault.initialize("public antigravity acp onboarding phrase");
 const profile:TrustedConnectionProfile={id:"public-antigravity-acp",provider:"antigravity-cli-acp",hostId:"public-fixture-host",mode:"local_personal",experimental:true,binaryVersion:"not-executed",binarySHA256:"a".repeat(64),schemaDigest:"b".repeat(64)};
 const port:ConnectionRuntimePort={profile:()=>profile,diagnose:async()=>{throw Error("No external runtime in unit test");},stop:async()=>{}};
 const connections=new PersonalConnections(db,vault,port),source=new PersonalOnboardingSource(db,connections,null,null),onboarding=new PersonalOnboarding(db,vault,source);
 try{const expected=()=>onboarding.get().expected!,c=connections.create({clientId:randomUUID(),spaceId:"unified",profileId:profile.id,label:"Antigravity CLI ACP"},expected());
 expect(()=>source.select("gemini-cli-acp",c.id,c.revision)).toThrow();
 const saved=onboarding.change(expected(),0,randomUUID(),{kind:"target",provider:"antigravity-cli-acp",connectionId:c.id,connectionRevision:c.revision});
 expect(saved.progress?.target?.provider).toBe("antigravity-cli-acp");expect(saved.progress?.target?.connectionId).toBe(c.id);expect(saved.evidence.currentRoundtrip).toBe(false);expect(saved.evidence.state).toBe("tool_isolation_unverified");
 }finally{connections.dispose();vault.dispose();db.close();}
});
