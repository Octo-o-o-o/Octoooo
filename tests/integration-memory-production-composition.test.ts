import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../apps/gateway/src/adapters/sqlite/personal-data-principals.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {memoryHostFixture} from './integration-memory-host-fixture.js';

it('composes the ordinary Gateway Memory graph with its exact existing DataAccess and grants nothing on installation',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memory-original-composition-'));ensurePrivateDirectory(root);const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC isolated Memory composition');const dispatch=new PersonalDispatch(db,vault),data=new PersonalDataAccess(db,vault,new LocalDataPrincipals(vault));let runtime:PersonalExecutionRuntime|undefined;
  try{
    const before=db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='integration'").get();runtime=await PersonalExecutionRuntime.open(join(root,'execution'),'http://localhost:18787',db,vault,dispatch,()=> 'PUBLIC-owner',data);
    expect(runtime.memory.data).toBe(data);expect(runtime.memory.registry.usesDatabase(db)).toBe(true);expect(runtime.memory.sources.usesDatabase(db)).toBe(true);expect(runtime.memory.signing.usesDatabase(db)).toBe(true);expect(runtime.memory.uses.usesDatabase(db)).toBe(true);
    expect(db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='integration'").get()).toEqual(before);expect(runtime.database.db.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual({n:0});expect(runtime.database.db.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    const request=memoryHostFixture().request;await expect(runtime.memory.authority.authorize(request)).rejects.toThrow();const authority=runtime.memory.authority;await runtime.close();runtime=undefined;await expect(authority.authorize(request)).rejects.toThrow('AUTH_REVOKED');
  }finally{await runtime?.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
});
