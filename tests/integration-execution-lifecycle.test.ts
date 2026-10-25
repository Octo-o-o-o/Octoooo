import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {ExecutionLifecycleLease} from '../apps/gateway/src/gateway/execution-lifecycle.js';
import {composeExecutionGateway} from '../apps/gateway/src/gateway/execution-composition.js';
import {SqliteExecutionDatabase} from '../apps/gateway/src/adapters/sqlite/execution.js';
import {ensurePrivateDirectory,ensurePrivateSqlite,writePrivateFileExclusive,readPrivateFileSync} from '../apps/gateway/src/private-fs.js';

it('excludes a second writer and archives a proved-dead legacy marker before recovery',async()=>{
  const home=mkdtempSync(join(tmpdir(),'integration-lifecycle-'));ensurePrivateDirectory(home);let lease:ExecutionLifecycleLease|undefined;
  try{
    const child=spawn(process.execPath,['-e',''],{stdio:'ignore',windowsHide:true});await once(child,'exit');
    const id=randomUUID(),source=JSON.stringify({format:'anyvia.gateway-writer/1',id,pid:child.pid,config:join(home,'old.json'),tenants:['tenant-a']});writePrivateFileExclusive(join(home,'gateway-writer.lock'),source);
    lease=ExecutionLifecycleLease.acquire(home,join(home,'new.json'),['tenant-a']);lease.assertCurrent();
    expect(readPrivateFileSync(join(home,'gateway-writer.retired-'+id+'.json'))).toBe(source);
    expect(()=>ExecutionLifecycleLease.acquire(home,join(home,'other.json'),['tenant-a'])).toThrow();lease.close();lease.close();lease=undefined;
    expect(existsSync(join(home,'gateway-writer.lock'))).toBe(false);
    lease=ExecutionLifecycleLease.acquire(home,join(home,'new.json'),['tenant-a']);lease.assertCurrent();
  }finally{lease?.close();rmSync(home,{recursive:true,force:true});}
});

it('releases composition resources after an early configuration failure and preserves the original SQLite database',async()=>{
  const home=mkdtempSync(join(tmpdir(),'integration-compose-failure-'));ensurePrivateDirectory(home);
  try{
    const path=join(home,'execution.sqlite');ensurePrivateSqlite(path);const raw=new Database(path);new SqliteExecutionDatabase(raw,{migrate:true});raw.exec("CREATE TABLE preserved_fixture(value TEXT);INSERT INTO preserved_fixture VALUES('PUBLIC original data')");raw.close();
    const config=join(home,'execution.json');writePrivateFileExclusive(config,JSON.stringify({format:'anyvia.execution/1',home,bind:'localhost',port:0,tenants:['tenant-a'],database:{engine:'sqlite',path},tls:{key:join(home,'missing-tls-key'),cert:join(home,'missing-cert'),ca:join(home,'missing-ca')},signing:{kid:'missing',key:join(home,'missing-signing-key')},vault_key_file:join(home,'missing-vault-keys'),web_root:join(home,'web'),passkey:{origin:'https://localhost:18080',rp_id:'localhost'}}));
    for(let attempt=0;attempt<2;attempt++){await expect(composeExecutionGateway(config)).rejects.toThrow();expect(existsSync(join(home,'gateway-writer.lock'))).toBe(false);}
    const inspect=new Database(path,{readonly:true});try{expect(inspect.prepare('SELECT value FROM preserved_fixture').get()).toEqual({value:'PUBLIC original data'});}finally{inspect.close();}
    expect(readdirSync(home).some(name=>name.startsWith('gateway-writer.retired-'))).toBe(false);
  }finally{rmSync(home,{recursive:true,force:true});}
});
