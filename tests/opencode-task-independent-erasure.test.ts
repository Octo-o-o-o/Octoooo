import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {test,expect} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
test('independent OpenCode Case erasure clears authenticated residual ciphertext even if old projection marks deleted',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public-review-only');const status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence},cases=new PersonalCases(db,vault);
 try{const c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'Public isolated erasure test',expectations:[],hardConstraints:[]},'owner',expected),id=randomUUID(),objectId='opencode-invocation:'+id;
 vault.withObservedTime(()=>db.transaction(()=>vault.writeCaseObject('unified',objectId,1,{id,spaceId:'unified',caseId:c.id,prompt:'public residual fixture'})).immediate());
 db.prepare("UPDATE personal_objects SET state='deleted' WHERE id=?").run(objectId);
 cases.delete('unified',c.id,c.revision,'owner',expected);
 const remaining=db.prepare('SELECT envelope FROM personal_objects WHERE id=?').get(objectId) as {envelope:unknown}|undefined;expect(remaining?.envelope===undefined||remaining.envelope===null||remaining.envelope==='').toBe(true);
 }finally{vault.dispose();db.close();}
});
