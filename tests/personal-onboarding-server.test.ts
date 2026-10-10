import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {test,expect} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import {PersonalOnboarding} from '../apps/gateway/src/adapters/sqlite/personal-onboarding.js';
import {PersonalOnboardingSource} from '../apps/gateway/src/adapters/sqlite/personal-onboarding-source.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import type {TrustedConnectionProfile} from '../apps/gateway/src/modules/shared/connection-types.js';

// Denial-only ports verify persistence/schema without claiming any provider activity.
test.each(['opencode-server','openclaw-gateway','claude-agent-sdk'] as const)('UPGRADE.T07.862 %s onboarding preserves its own identity and cannot borrow a Codex receipt',async provider=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public server onboarding phrase');let calls=0;
 const profile:TrustedConnectionProfile={id:'public-'+provider,provider,hostId:'public-host',mode:provider==='openclaw-gateway'?'external_gateway':'local_personal',experimental:true,binaryVersion:'not-executed',binarySHA256:provider==='openclaw-gateway'?null:'a'.repeat(64),schemaDigest:'b'.repeat(64)};
 const connections=new PersonalConnections(db,vault,{profile:()=>profile,diagnose:async()=>{calls++;throw Error('No real provider in this denial-only test');},stop:async()=>{}});
 const source=new PersonalOnboardingSource(db,connections,null,null),onboarding=new PersonalOnboarding(db,vault,source);
 try{
  const expected=onboarding.get().expected!,connection=connections.create({clientId:randomUUID(),spaceId:'unified',profileId:profile.id,label:'Public server test'},expected);
  const saved=onboarding.change(expected,0,randomUUID(),{kind:'target',provider,connectionId:connection.id,connectionRevision:connection.revision});
  expect(saved.progress?.target?.provider).toBe(provider);expect(validOwnerHttpContract('personal-onboarding',saved)).toBe(true);
  expect(saved.evidence).toMatchObject({currentRoundtrip:false,historicRoundtrip:false,state:'tool_isolation_unverified'});expect(saved.evidence.detail).not.toContain('该 ACP');
  expect(()=>source.select('codex',connection.id,connection.revision)).toThrow();
  expect(()=>onboarding.change(expected,1,randomUUID(),{kind:'trial',trialId:randomUUID()})).toThrow();
  expect(()=>onboarding.change(expected,1,randomUUID(),{kind:'finish'})).toThrow();expect(onboarding.get().progress?.revision).toBe(1);expect(calls).toBe(0);
 }finally{connections.dispose();vault.dispose();db.close();}
});
