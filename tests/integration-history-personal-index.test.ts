import {expect,test,vi} from 'vitest';
import Database from 'better-sqlite3';
import {migratePersonalIntegrationIndex} from '../apps/gateway/src/adapters/sqlite/personal-integration-schema.js';
test('original Personal integration metadata upgrades atomically without reading encrypted intents or changing operation identities',()=>{
  const db=new Database(':memory:');
  try{
    db.exec(`CREATE TABLE personal_integration_version(version INTEGER PRIMARY KEY CHECK(version=1));INSERT INTO personal_integration_version VALUES(1);
      CREATE TABLE personal_integration_operations(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,actor_id TEXT NOT NULL,connection_id TEXT NOT NULL,operation_id TEXT NOT NULL,input_digest TEXT NOT NULL,state TEXT NOT NULL,object_id TEXT NOT NULL,UNIQUE(tenant_id,actor_id,connection_id,operation_id));
      INSERT INTO personal_integration_operations VALUES('i','t','a','c','o','digest','staged','original-encrypted-object');`);
    const before=db.prepare('SELECT * FROM personal_integration_operations').get(),exec=db.exec.bind(db);
    const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=exec(sql);if(sql.startsWith('ALTER TABLE personal_integration_operations'))throw Error('fixture interrupted migration');return result;});
    try{expect(()=>migratePersonalIntegrationIndex(db)).toThrow('fixture interrupted migration');}finally{fault.mockRestore();}
    expect(db.prepare('SELECT version FROM personal_integration_version').get()).toEqual({version:1});expect(db.prepare('SELECT * FROM personal_integration_operations').get()).toEqual(before);
    migratePersonalIntegrationIndex(db);migratePersonalIntegrationIndex(db);
    expect(db.prepare('SELECT * FROM personal_integration_operations').get()).toEqual({...before as object,state:'execution_attempted',contract_version:null,schema_digest:null});
    expect(db.prepare('SELECT version FROM personal_integration_version').get()).toEqual({version:2});
    expect(()=>db.exec("INSERT INTO personal_integration_operations VALUES('new','t','a','c','new-op','x','staged','x')")).toThrow('10 columns');
    expect(()=>db.exec("UPDATE personal_integration_operations SET operation_id='different'")).toThrow('immutable integration operation identity');
    expect(()=>db.exec('DELETE FROM personal_integration_operations')).toThrow('integration operation history required');
    db.exec('INSERT INTO personal_integration_migrations VALUES(3,0)');const snapshot=db.prepare('SELECT * FROM personal_integration_operations').all();
    expect(()=>migratePersonalIntegrationIndex(db)).toThrow('RESTORE_QUARANTINED');expect(db.prepare('SELECT * FROM personal_integration_operations').all()).toEqual(snapshot);
  }finally{db.close();}
});
