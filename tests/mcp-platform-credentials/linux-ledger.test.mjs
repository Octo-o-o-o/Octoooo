import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,chmodSync,writeFileSync,readFileSync,rmSync,unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {CredentialStore} from './mcp-client-credentials.mjs';
import Database from 'better-sqlite3';
test('UPGRADE.T04.869 actual Linux private SQLite ledger/CLI restart retains pending outcome and bound AEAD',()=>{
  const root=mkdtempSync(join(homedir(),'.anyvia-ledger-synthetic-'));chmodSync(root,0o700);
  let store;
  try{
    mkdirSync(join(root,'secrets'),{mode:0o700});mkdirSync(join(root,'ledger'),{mode:0o700});
    const secret=join(root,'secrets','key'),path=join(root,'ledger','credentials.sqlite');writeFileSync(secret,randomBytes(32),{mode:0o600});
    const env={...process.env,ANYVIA_MCP_SECRET_MOUNT:secret};
    store=new CredentialStore(path,env);
    const p=store.create({nodeId:randomUUID(),installationId:randomUUID(),clientId:randomUUID(),issuer:'https://synthetic.example/',resource:'https://synthetic.example/mcp',redirectUri:'http://127.0.0.1:19867/anyvia-mcp/callback',requestedScope:'data:read',allowLoopbackDevelopment:false});
    const ticket=store.begin(p.id,1,'exchange_pending'),access=randomBytes(32).toString('base64url'),refresh=randomBytes(32).toString('base64url');
    store.commit(ticket,{access_token:access,refresh_token:refresh,token_type:'Bearer',scope:'data:read',expiresAt:Date.now()+100000,issuer:p.issuer});
    assert.equal(store.access(p.id,Date.now()).token,access);store.close();store=null;
    assert.equal(readFileSync(path).includes(Buffer.from(access)),false);assert.equal(readFileSync(path).includes(Buffer.from(refresh)),false);
    const child=spawnSync(process.execPath,['--input-type=module','-e',`import {credentialCli} from './mcp-client-cli.mjs'; await credentialCli(['mcp-status','--profile',process.argv[1]],{databasePath:process.argv[2]});`,p.id,path],{cwd:import.meta.dirname,env,encoding:'utf8'});
    assert.equal(child.status,0,child.stderr);const status=JSON.parse(child.stdout);assert.equal(status.state,'ready');assert.equal(status.protectionProvider,'linux-explicit-secret-mount-v1');assert.equal(child.stdout.includes(access),false);
    store=new CredentialStore(path,env);assert.equal(store.access(p.id,Date.now()).token,access);
    store.begin(p.id,store.status(p.id).revision,'refresh_pending');store.close();store=new CredentialStore(path,env);
    assert.throws(()=>store.access(p.id,Date.now()),/unknown/);assert.throws(()=>store.begin(p.id,store.status(p.id).revision,'exchange_pending'));
    store.disable(p.id);assert.equal(store.status(p.id).currentFamilyRemoteRevocation,'unknown');
  }finally{store?.close();rmSync(root,{recursive:true,force:true});}
});
test('UPGRADE.T04.873 missing external key refuses access but never prevents durable local disable',()=>{
 const root=mkdtempSync(join(homedir(),'.anyvia-key-loss-synthetic-'));chmodSync(root,0o700);let store;
 try{mkdirSync(join(root,'secrets'),{mode:0o700});mkdirSync(join(root,'ledger'),{mode:0o700});const secret=join(root,'secrets','key'),path=join(root,'ledger','credentials.sqlite');writeFileSync(secret,randomBytes(32),{mode:0o600});const env={...process.env,ANYVIA_MCP_SECRET_MOUNT:secret};store=new CredentialStore(path,env);const p=store.create({nodeId:randomUUID(),installationId:randomUUID(),clientId:randomUUID(),issuer:'https://synthetic.example/',resource:'https://synthetic.example/mcp',redirectUri:'http://127.0.0.1:19867/anyvia-mcp/callback',requestedScope:'data:read',allowLoopbackDevelopment:false});const ticket=store.begin(p.id,1,'exchange_pending');store.commit(ticket,{access_token:randomBytes(32).toString('base64url'),refresh_token:randomBytes(32).toString('base64url'),token_type:'Bearer',scope:'data:read',expiresAt:Date.now()+100000,issuer:p.issuer});store.close();store=null;unlinkSync(secret);
 store=new CredentialStore(path,env);assert.equal(store.status(p.id).protection,'unavailable');assert.throws(()=>store.access(p.id,Date.now()));store.disable(p.id);assert.equal(store.status(p.id).state,'disabled');assert.equal(store.status(p.id).currentFamilyRemoteRevocation,'unknown');assert.throws(()=>store.begin(p.id,store.status(p.id).revision,'exchange_pending'));
 }finally{store?.close();rmSync(root,{recursive:true,force:true});}
});
test('UPGRADE.T04.874 OS cleanup unknown stays durable and retries only explicit idempotent cleanup',()=>{
 const root=mkdtempSync(join(homedir(),'.anyvia-cleanup-unknown-synthetic-'));chmodSync(root,0o700);let store;
 try{mkdirSync(join(root,'secrets'),{mode:0o700});mkdirSync(join(root,'ledger'),{mode:0o700});const secret=join(root,'secrets','key'),path=join(root,'ledger','credentials.sqlite');writeFileSync(secret,randomBytes(32),{mode:0o600});const env={...process.env,ANYVIA_MCP_SECRET_MOUNT:secret};store=new CredentialStore(path,env);const p=store.create({nodeId:randomUUID(),installationId:randomUUID(),clientId:randomUUID(),issuer:'https://synthetic.example/',resource:'https://synthetic.example/mcp',redirectUri:'http://127.0.0.1:19867/anyvia-mcp/callback',requestedScope:'data:read',allowLoopbackDevelopment:false});store.disable(p.id);
 // Explicit fault injection, NOT evidence of a real successful Keychain operation.
 store.protection.cleanup=()=>{throw new Error('synthetic OS outcome unknown');};
 assert.throws(()=>store.cleanupProtection(p.id),/synthetic OS outcome unknown/);const revision=store.status(p.id).revision;assert.equal(store.status(p.id).state,'protection_cleanup_pending');assert.throws(()=>store.cleanupProtection(p.id),/synthetic OS outcome unknown/);assert.equal(store.status(p.id).revision,revision);assert.throws(()=>store.disable(p.id),/cleanup pending/);assert.throws(()=>store.begin(p.id,revision,'exchange_pending'));store.close();store=new CredentialStore(path,env);assert.equal(store.status(p.id).state,'protection_cleanup_pending');assert.equal(store.cleanupProtection(p.id).protectionMaterial,'external_reference_retained');assert.equal(store.cleanupProtection(p.id).protectionMaterial,'external_reference_retained');assert.equal(store.status(p.id).state,'disabled');
 }finally{store?.close();rmSync(root,{recursive:true,force:true});}
});
test('UPGRADE.T04.872 cleanup fault persists pending across restart and never removes external mount',()=>{
  const root=mkdtempSync(join(homedir(),'.anyvia-cleanup-synthetic-'));chmodSync(root,0o700);let store,db;
  try{
    mkdirSync(join(root,'secrets'),{mode:0o700});mkdirSync(join(root,'ledger'),{mode:0o700});const secret=join(root,'secrets','key'),path=join(root,'ledger','credentials.sqlite'),key=randomBytes(32);writeFileSync(secret,key,{mode:0o600});const env={...process.env,ANYVIA_MCP_SECRET_MOUNT:secret};store=new CredentialStore(path,env);
    const p=store.create({nodeId:randomUUID(),installationId:randomUUID(),clientId:randomUUID(),issuer:'https://synthetic.example/',resource:'https://synthetic.example/mcp',redirectUri:'http://127.0.0.1:19867/anyvia-mcp/callback',requestedScope:'data:read',allowLoopbackDevelopment:false});store.disable(p.id);
    db=new Database(path);db.exec("CREATE TRIGGER fail_cleanup BEFORE INSERT ON credential_audit WHEN NEW.operation='protection.cleanup_external_reference_retained' BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END");
    assert.throws(()=>store.cleanupProtection(p.id),/synthetic audit failure/);assert.equal(store.status(p.id).state,'protection_cleanup_pending');assert.throws(()=>store.begin(p.id,store.status(p.id).revision,'exchange_pending'));store.close();store=new CredentialStore(path,env);assert.equal(store.status(p.id).state,'protection_cleanup_pending');db.exec('DROP TRIGGER fail_cleanup');
    const result=store.cleanupProtection(p.id);assert.equal(result.protectionMaterial,'external_reference_retained');assert.deepEqual(readFileSync(secret),key);assert.equal(store.status(p.id).state,'disabled');
  }finally{db?.close();store?.close();rmSync(root,{recursive:true,force:true});}
});
