import Database from 'better-sqlite3';
import {randomBytes} from 'node:crypto';
import {expect,it} from 'vitest';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {assertIntegrationJournalReady} from '../apps/agent-host/src/integration-journal-migration.js';

it('opens a prepared Host journal without any schema or data mutation',()=>{
  const sql:string[]=[],db=new Database(':memory:',{verbose:s=>sql.push(String(s))}),key=randomBytes(32);
  try{new IntegrationHostJournal(db,key);const schema=db.prepare('SELECT * FROM sqlite_master ORDER BY name').all();sql.length=0;
    new IntegrationHostJournal(db,key,{existingOnly:true});expect(db.prepare('SELECT * FROM sqlite_master ORDER BY name').all()).toEqual(schema);
    expect(sql.filter(s=>/^(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE)\b/i.test(s))).toEqual([]);
  }finally{db.close();}
});
for(const damage of ['trigger','table','constraint'])it(`refuses a version-2 journal with missing ${damage} and does not repair it`,()=>{
  const db=new Database(':memory:'),key=randomBytes(32);try{new IntegrationHostJournal(db,key);
    if(damage==='trigger')db.exec('DROP TRIGGER integration_inbox_writer_v2_insert');
    if(damage==='table')db.exec('DROP TABLE integration_queries');
    if(damage==='constraint'){db.exec('DROP TABLE integration_queries;CREATE TABLE integration_queries(effect_id TEXT,identity_digest TEXT NOT NULL,receipt_revision TEXT NOT NULL,receipt_digest TEXT NOT NULL)');}
    const before=db.prepare('SELECT * FROM sqlite_master ORDER BY name').all();
    expect(()=>assertIntegrationJournalReady(db)).toThrow('RESTORE_QUARANTINED');
    expect(()=>new IntegrationHostJournal(db,key,{existingOnly:true})).toThrow('RESTORE_QUARANTINED');
    expect(db.prepare('SELECT * FROM sqlite_master ORDER BY name').all()).toEqual(before);
  }finally{db.close();}
});
for(const temporary of [false,true])it(`rejects an extra ${temporary?'temporary':'persistent'} trigger before it can change retained evidence`,()=>{
  const db=new Database(':memory:'),key=randomBytes(32);try{new IntegrationHostJournal(db,key);
    db.prepare('INSERT INTO integration_queries VALUES(?,?,?,?)').run('retained-old-effect','original-identity','1','original-receipt');
    db.exec(`CREATE ${temporary?'TEMP ':''}TRIGGER unexpected_receipt_rewrite AFTER INSERT ON integration_queries WHEN NEW.effect_id!='retained-old-effect' BEGIN UPDATE integration_queries SET receipt_digest='rewritten' WHERE effect_id='retained-old-effect'; END`);
    const before=db.prepare('SELECT * FROM integration_queries').all();
    expect(()=>new IntegrationHostJournal(db,key,{existingOnly:true})).toThrow('RESTORE_QUARANTINED');
    expect(db.prepare('SELECT * FROM integration_queries').all()).toEqual(before);
  }finally{db.close();}
});
it('permits unrelated application tables and their triggers',()=>{
  const db=new Database(':memory:'),key=randomBytes(32);try{new IntegrationHostJournal(db,key);
    db.exec('CREATE TABLE unrelated(value TEXT);CREATE TRIGGER unrelated_log AFTER INSERT ON unrelated BEGIN SELECT 1; END');
    expect(()=>new IntegrationHostJournal(db,key,{existingOnly:true})).not.toThrow();
  }finally{db.close();}
});
