import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {it,expect} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import type {ConnectionRuntimePort,ConnectionDiagnostic} from '../apps/gateway/src/modules/shared/connection-types.js';

/** Real SQLite original PairTicket; protocol peer is explicitly synthetic. */
async function fixture(){
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public isolated pairing guard test');const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
 let guard:((write:()=>void)=>void)|undefined;
 const profile={id:'codex-owned-stdio-local',provider:'codex' as const,hostId:'public-host',mode:'local_personal' as const,experimental:true as const,binaryVersion:'public-software-peer',binarySHA256:'a'.repeat(64),schemaDigest:'b'.repeat(64)};
 const diagnostic:ConnectionDiagnostic={binaryVersion:profile.binaryVersion,binarySHA256:profile.binarySHA256,schemaDigest:profile.schemaDigest,experimental:true,account:{state:'present',mode:'public-synthetic',vendorAccountId:null,label:null},policy:{readOnly:true,toolsDisabled:false,networkDisabled:null},evidence:[]};
 const runtime:ConnectionRuntimePort={profile:()=>profile,stop:async()=>{},diagnose:async()=>diagnostic,beginPair:async(_connection,_signal,withCurrent)=>{guard=withCurrent;withCurrent!(()=>{expect(db.inTransaction).toBe(true);});return {loginId:'public-login',verificationUrl:'https://auth.openai.com/codex/device',userCode:'PUBLIC-FIXTURE',storage:'ephemeral',expiresAt:Date.now()+60000};},pairStatus:()=>({state:'succeeded',expiresAt:Date.now()+60000,storage:'ephemeral'}),completePair:async()=>diagnostic,cancelPair:async()=>{}};
 const connections=new PersonalConnections(db,vault,runtime),c=connections.create({clientId:randomUUID(),spaceId:'unified',profileId:profile.id,label:'Public guard fixture'},expected);
 const pairing=await connections.pairStart('unified',c.id,c.revision,expected);
 if(!guard)throw Error('guard missing');
 return {db,vault,connections,c,expected,pairing,guard,close(){connections.dispose();vault.dispose();db.close();}};
}
it('UPGRADE.T06.402 original durable PairTicket guards each native transport write inside one transaction',async()=>{const f=await fixture();try{let writes=0;f.guard(()=>{expect(f.db.inTransaction).toBe(true);writes++;});expect(writes).toBe(1);await f.connections.pairCancel('unified',f.pairing.ticketId,f.expected);expect(()=>f.guard(()=>{writes++;})).toThrow();expect(writes).toBe(1);}finally{f.close();}});
it('UPGRADE.T06.403 completed native pair cannot reuse old authentication lane authority',async()=>{const f=await fixture();try{await f.connections.pairCheck('unified',f.pairing.ticketId,f.expected);let writes=0;expect(()=>f.guard(()=>{writes++;})).toThrow();expect(writes).toBe(0);}finally{f.close();}});
it('UPGRADE.T06.404 lock cannot keep original transport authority alive',async()=>{const f=await fixture();try{f.vault.lock();let writes=0;expect(()=>f.guard(()=>{writes++;})).toThrow();expect(writes).toBe(0);}finally{f.close();}});
it('UPGRADE.T06.405 authenticated ticket revision corruption rejects native bytes instead of using stale in-memory state',async()=>{const f=await fixture();try{const id='connection-attempt:'+f.pairing.ticketId,item=f.vault.readCaseObject('unified',id)!;f.vault.withObservedTime(()=>f.db.transaction(()=>f.vault.writeCaseObject('unified',id,item.revision+1,item.value)).immediate());let writes=0;expect(()=>f.guard(()=>{writes++;})).toThrow();expect(writes).toBe(0);}finally{f.close();}});
