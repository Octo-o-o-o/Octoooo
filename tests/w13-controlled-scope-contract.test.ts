import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {it,expect} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import type {ConnectionRuntimePort} from '../apps/gateway/src/modules/shared/connection-types.js';
async function probe(profileScope:boolean,diagnosticScope:boolean){
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public synthetic scope boundary');
 const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
 const profile={id:'public-software-scope-fixture',provider:'codex' as const,hostId:'public-host',mode:'local_personal' as const,experimental:true as const,binaryVersion:'synthetic',binarySHA256:'a'.repeat(64),schemaDigest:'b'.repeat(64),...(profileScope?{executionScope:'linux_public_empty_v1' as const}:{})};
 const runtime:ConnectionRuntimePort={profile:()=>profile,stop:async()=>{},diagnose:async()=>({binaryVersion:profile.binaryVersion,binarySHA256:profile.binarySHA256,schemaDigest:profile.schemaDigest,experimental:true,...(diagnosticScope?{executionScope:'linux_public_empty_v1' as const}:{}),account:{state:'missing',mode:null,vendorAccountId:null,label:null},policy:{readOnly:true,toolsDisabled:false,networkDisabled:false},evidence:[]})};
 const service=new PersonalConnections(db,vault,runtime),created=service.create({clientId:randomUUID(),spaceId:'unified',profileId:profile.id,label:'Public software fixture, not native host proof'},expected);
 try{return await service.diagnose('unified',created.id,created.revision,expected);}finally{service.dispose();vault.dispose();db.close();}
}
it('UPGRADE.T06.414 diagnostic JSON cannot self-declare scoped execution on an ordinary trusted profile',async()=>{
 await expect(probe(false,true)).rejects.toThrow('受管范围');await expect(probe(true,false)).rejects.toThrow('受管范围');
});
it('UPGRADE.T06.415 matching internal profile scope preserves actual tools/network flags and does not report available',async()=>{
 const result=await probe(true,true);expect(result.state).toBe('authentication_required');expect(result.diagnostic?.policy).toEqual({readOnly:true,toolsDisabled:false,networkDisabled:false});
 const ordinary=await probe(false,false);expect(ordinary.state).toBe('incompatible');
});
