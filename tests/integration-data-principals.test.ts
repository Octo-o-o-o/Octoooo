import {expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../apps/gateway/src/adapters/sqlite/personal-data-principals.js';
import type {DataPrincipal,DataPrincipalRegistry} from '../apps/gateway/src/adapters/sqlite/data-access-types.js';

const principal=(id:string):DataPrincipal=>({id,revision:1,locality:'remote',providerId:'PUBLIC-provider',installationId:'PUBLIC-installation',hostKeyId:'PUBLIC-key',hostId:'PUBLIC-host',connectionId:'PUBLIC-connection',sessionId:'PUBLIC-session',audience:'PUBLIC-audience'});
function page(ids:string[],stale:ReadonlySet<string>=new Set()):DataPrincipalRegistry {
  return{resolve:id=>{if(!ids.includes(id)||stale.has(id))throw Error('PUBLIC unavailable');return principal(id);},listAvailable:(after='',limit=48)=>{const rows=ids.filter(id=>id>after).sort().slice(0,limit+1),selected=rows.slice(0,limit);return{principals:selected.filter(id=>!stale.has(id)).map(principal),nextAfter:rows.length>limit?selected.at(-1)!:null};}};
}
it('merges trusted original recipient directories without skipping a sparse page, duplicating identities or falling back to another registry',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC principal directory fixture');
  try{
    const a=Array.from({length:57},(_,index)=>'mcp:PUBLIC-'+String(index).padStart(3,'0')),b=Array.from({length:51},(_,index)=>'octodesk-memory:PUBLIC-'+String(index).padStart(3,'0')),stale=new Set(b.slice(0,48));
    const base=page([...a,b[0]!]),native=Object.assign(page(b,stale),{usesDatabase:(candidate:Database.Database)=>candidate===db}),data=new PersonalDataAccess(db,vault,new LocalDataPrincipals(vault,base));
    data.attachIntegrationPrincipals(native);data.attachIntegrationPrincipals(native);
    expect(()=>data.attachIntegrationPrincipals({...native,usesDatabase:()=>false})).toThrow('fixed original Personal');
    const ids:string[]=[];let after='';for(let attempts=0;attempts<10;attempts++){
      const next=data.ownerPrincipals('unified',after);ids.push(...next.principals.map(value=>value.id));if(next.nextAfter===null)break;expect(next.nextAfter>after).toBe(true);after=next.nextAfter;
    }
    expect(ids).toEqual(['anyvia.local.compiler','anyvia.local.owner',...a,...b.slice(48)]);expect(new Set(ids).size).toBe(ids.length);
    // A generic directory cannot revive an unavailable Native registration.
    expect(ids).not.toContain(b[0]);
  }finally{vault.dispose();db.close();}
});
