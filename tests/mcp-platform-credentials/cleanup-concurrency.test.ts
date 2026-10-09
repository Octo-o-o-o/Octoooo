import {test,expect} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {CredentialStore} from '../../apps/gateway/src/adapters/mcp-client-credentials.js';
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'anyvia-cleanup-review-'));
 const a=new CredentialStore(join(root,'credentials.sqlite')),b=new CredentialStore(join(root,'credentials.sqlite'));
 const p=a.create({nodeId:randomUUID(),installationId:randomUUID(),clientId:randomUUID(),issuer:'https://synthetic.example/',resource:'https://synthetic.example/mcp',redirectUri:'http://127.0.0.1:19867/anyvia-mcp/callback',requestedScope:'data:read',allowLoopbackDevelopment:false});
 const tokens={access_token:'a'.repeat(43),refresh_token:'r'.repeat(43),token_type:'Bearer' as const,scope:'data:read',expiresAt:Date.now()+100000,issuer:p.issuer};
 let key=false,protectCalls=0;
 const protection={id:'explicit-test-fault-provider',status:()=> 'available',protect(clear:Buffer){key=true;protectCalls++;return Buffer.from(clear);},unprotect(cipher:Buffer){if(!key)throw Error('key missing');return Buffer.from(cipher);},cleanup(){key=false;return 'removed' as const;},close(){}};
 Object.assign(a,{protection});Object.assign(b,{protection});
 return {a,b,p,tokens,protection,get key(){return key;},get protectCalls(){return protectCalls;},close(){a.close();b.close();rmSync(root,{recursive:true,force:true});}};
}
test('UPGRADE.T04.875 cleanup excludes a second ledger connection until local OS removal and audit finish',()=>{
 const f=fixture();try{
  f.a.disable(f.p.id);let secondFinished=false,nested=false;
  const realCleanup=f.protection.cleanup;
  f.protection.cleanup=()=>{
   if(!nested){nested=true;try{f.b.cleanupProtection(f.p.id);const t=f.b.begin(f.p.id,f.b.status(f.p.id).revision,'exchange_pending');f.b.commit(t,f.tokens);secondFinished=true;}catch(e){if(!/locked/.test(String(e)))throw e;}}
   return realCleanup();
  };
  let error:unknown;try{f.a.cleanupProtection(f.p.id);}catch(e){error=e;}
  expect({secondFinished,keyPresent:f.key,error:String(error)}).toEqual({secondFinished:false,keyPresent:false,error:'undefined'});
  const ticket=f.b.begin(f.p.id,f.b.status(f.p.id).revision,'exchange_pending');f.b.commit(ticket,f.tokens);
  expect(f.b.access(f.p.id,Date.now())?.token).toBe(f.tokens.access_token);
 }finally{f.close();}
});
test('UPGRADE.T04.876 a revoked late token response cannot create OS key material',()=>{
 const f=fixture();try{
  const ticket=f.a.begin(f.p.id,1,'exchange_pending');f.b.disable(f.p.id);f.b.cleanupProtection(f.p.id);
  expect(()=>f.a.commit(ticket,f.tokens)).toThrow(/Late credential/);
  expect({keyPresent:f.key,protectCalls:f.protectCalls}).toEqual({keyPresent:false,protectCalls:0});
 }finally{f.close();}
});
