import {it,expect} from 'vitest';
import type {TransactionPlan} from '../apps/gateway/src/modules/execution/ports/database.js';
import {executionFixture,fixtureScope} from './multi-device-fixture.js';

it('runs the same ORIGINAL declared read synchronously against current rows and refuses any effect write or Promise',async()=>{
  const f=await executionFixture(),scope=fixtureScope(),reads=[{name:'member',table:'memberships' as const,where:{id:scope.actor}}],read:TransactionPlan<string>={readOnly:true,reads,apply:rows=>({result:String(rows.get('member')![0]!.role),writes:[]})};
  try{
    expect(f.database.readCurrent(scope,read)).toBe('owner');
    await f.database.transact(scope,{reads,apply:rows=>{const row=rows.get('member')![0]!;return{result:null,writes:[{table:'memberships',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),role:'viewer'}}]};}});
    expect(f.database.readCurrent(scope,read)).toBe('viewer');
    expect(()=>f.database.readCurrent(scope,{...read,readOnly:false})).toThrow('AUTH_REVOKED');
    expect(()=>f.database.readCurrent(scope,{readOnly:true,reads,apply:rows=>{const row=rows.get('member')![0]!;return{result:null,writes:[{table:'memberships',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),role:'owner'}}]};}})).toThrow('AUTH_REVOKED');
    expect(f.database.readCurrent(scope,read)).toBe('viewer');
    const promise={...read,apply:()=>({result:Promise.resolve('not-current'),writes:[]})} as unknown as TransactionPlan<string>;
    expect(()=>f.database.readCurrent(scope,promise)).toThrow('INVALID_REQUEST');
  }finally{await f.close();}
});
