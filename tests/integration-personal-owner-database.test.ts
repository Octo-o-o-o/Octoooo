import {expect,it,vi} from 'vitest';
import {HostError} from '@anyvia/contracts/host';
import {personalOwnerExecutionDatabase} from '../apps/gateway/src/gateway/personal-execution-owner-database.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import type {ExecutionDatabase,ExecutionTable} from '../apps/gateway/src/modules/execution/ports/database.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

it.each(['owner','session','device','membership','quarantine','authority-id','authority-epoch','strong-time'] as const)('rechecks %s in the committing Host management transaction after an adapter queue wait',async mode=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await originalExecutionFixture();let release!:()=>void,entered!:()=>void;
  try{
    const actor=structuredClone(f.actor);actor.scope.session={id:'fixture-session',generation:'1'};
    const edit=async(table:ExecutionTable,id:string,patch:Record<string,unknown>)=>f.ex.database.transact({...f.scope,service:true},{reads:[{name:'row',table,where:{id}}],apply:rows=>{const row=rows.get('row')![0]!;return{result:null,writes:[{table,expectedRevision:row.revision,value:{...row,...patch,revision:String(BigInt(row.revision)+1n)}}]};}});
    await edit('auth_sessions','fixture-session',{strong_auth_at:fixtureTime});
    let original='A';const held=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
    const queued:ExecutionDatabase={engine:'sqlite',close:async()=>{},transact:async(scope,plan)=>{entered();await held;return f.ex.database.transact(scope,plan);}};
    const database=personalOwnerExecutionDatabase(queued,actor,{authorityId:'authority-a',authorityEpoch:'1',assertCurrent:()=>{if(original!=='A')throw new HostError('AUTH_REVOKED');}});
    const action=new HostDirectory(database).manage(actor.scope,f.refs.nodeId,'drain');await started;
    if(mode==='owner')original='B';
    else if(mode==='session')await edit('auth_sessions','fixture-session',{refresh_generation:'2'});
    else if(mode==='device')await edit('devices',actor.scope.device!,{revoked_at:fixtureTime});
    else if(mode==='membership')await edit('memberships',actor.scope.actor,{role:'viewer'});
    else if(mode==='quarantine')await edit('tenants',actor.scope.tenant,{quarantined:true});
    else if(mode==='authority-id')await edit('tenants',actor.scope.tenant,{authority_id:'authority-b'});
    else if(mode==='authority-epoch')await edit('tenants',actor.scope.tenant,{authority_epoch:'2'});
    else clock.mockReturnValue(fixtureTime+300001);
    release();await expect(action).rejects.toThrow('AUTH_REVOKED');
    const node=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_nodes WHERE id=?').get(f.refs.nodeId) as {data:string}).data);expect(node.draining).toBe(false);
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual({n:0});
  }finally{release?.();await f.close();clock.mockRestore();}
});

it('allows the unchanged original actor and cannot be rebound to a service, another session or a stale cloned actor',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await originalExecutionFixture();
  try{
    const actor=structuredClone(f.actor);actor.scope.session={id:'fixture-session',generation:'1'};
    await f.ex.database.transact({...f.scope,service:true},{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:fixtureTime}}]};}});
    let checks=0;const database=personalOwnerExecutionDatabase(f.ex.database,actor,{authorityId:'authority-a',authorityEpoch:'1',assertCurrent:()=>{checks++;}}),directory=new HostDirectory(database),scope=structuredClone(actor.scope);
    const observed=String((f.ex.raw.prepare('SELECT revision FROM collaboration_nodes WHERE id=?').get(f.refs.nodeId) as {revision:number}).revision);
    actor.scope.session.generation='99';await directory.manage(scope,f.refs.nodeId,'drain',observed);expect(checks).toBe(1);
    await expect(directory.manage(scope,f.refs.nodeId,'resume',observed)).rejects.toThrow('FENCE_STALE');
    await expect(directory.revoke(scope,f.refs.nodeId,observed)).rejects.toThrow('FENCE_STALE');
    for(const changed of [{...scope,service:true},{...scope,session:{id:'another-session',generation:'1'}},{...scope,device:'another-device'}])await expect(directory.manage(changed,f.refs.nodeId,'resume')).rejects.toThrow('AUTH_REVOKED');
    expect(checks).toBe(3);
  }finally{await f.close();clock.mockRestore();}
});
