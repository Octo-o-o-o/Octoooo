import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {afterEach,expect,it} from 'vitest';
import {publishControlledSession,claimControlledSession,controlledSessionProfile} from '../apps/gateway/src/adapters/controlled-session-registry.js';
import {CodexStdio,ownedRuntime,stdioProfile} from '../apps/gateway/src/adapters/codex-stdio.js';
const cleanup:Array<()=>void>=[];
afterEach(()=>{for(const fn of cleanup.splice(0))fn();});
async function fixture(){
 const child=spawn(process.execPath,['-e',"process.stdin.on('data',b=>process.stdout.write(b))"],{stdio:['pipe','pipe','pipe'],env:{}});
 await once(child,'spawn');let valid=true,stops=0;
 const endpoint='stdio:/__anyvia_owned_session__/'+randomUUID(),epoch=randomUUID();
 const profile={executable:'/private/fixed/codex',home:'/private/home',cwd:'/private/public-workspace'};
 const lease=publishControlledSession({endpoint,profile,child,instanceEpoch:epoch,hostId:'public-software-host',assertCurrent:()=>{if(!valid)throw Error('Lease revoked');},assertOperation:()=>{/* Explicit software echo fixture only. */},stop:()=>{stops++;child.kill();}});
 cleanup.push(lease.close);return {child,endpoint,profile,epoch,lease,invalidate:()=>{valid=false;},stops:()=>stops};
}
it('UPGRADE.T06.406 internal owned registry grants exactly one pipe writer and snapshots identity',async()=>{
 const f=await fixture();f.profile.cwd='/mutated';expect(controlledSessionProfile(f.endpoint)?.profile.cwd).toBe('/private/public-workspace');
 const first=claimControlledSession(f.endpoint)!;expect(first.generation).toBe(f.epoch);
 expect(()=>claimControlledSession(f.endpoint)).toThrow('already has a writer');
 f.lease.close();expect(()=>first.assertCurrent()).toThrow();expect(f.stops()).toBe(1);
 expect(()=>stdioProfile(f.endpoint)).toThrow('受管实例已失效');
});
it('UPGRADE.T06.407 real child is adopted by sole CodexStdio and fixed cwd maps without trusting native paths',async()=>{
 const f=await fixture(),stdio=new CodexStdio(f.endpoint);cleanup.push(()=>stdio.terminate());
 await once(stdio,'open');expect(ownedRuntime(f.endpoint)?.generation).toBe(f.epoch);
 expect(()=>new CodexStdio(f.endpoint)).toThrow();
 const response=once(stdio,'message');stdio.send(JSON.stringify({id:1,method:'thread/start',params:{cwd:'/private/public-workspace'}}));
 const [bytes]=await response;expect(JSON.parse(String(bytes))).toEqual({id:1,method:'thread/start',params:{cwd:'/workspace'}});
 stdio.terminate();await stdio.stopped;expect(ownedRuntime(f.endpoint)).toBeNull();expect(f.stops()).toBe(1);
});
it('UPGRADE.T06.408 stale owned lease cannot write and unknown cwd cannot escape fixed mapping',async()=>{
 const f=await fixture(),stdio=new CodexStdio(f.endpoint);await once(stdio,'open');
 const error=await new Promise<Error|null|undefined>(resolve=>stdio.send(JSON.stringify({id:2,method:'thread/start',params:{cwd:'/host/secret'}}),resolve));
 expect(error?.message).toContain('outside fixed mapping');await stdio.stopped;expect(f.stops()).toBe(1);
 const next=await fixture(),current=new CodexStdio(next.endpoint);await once(current,'open');next.invalidate();
 expect(current.identity()).toBeNull();current.send('{}');await current.stopped;
});
it('UPGRADE.T06.409 old exact lease termination never closes a later unrelated owned instance',async()=>{
 const old=await fixture();old.lease.close();const newer=await fixture();const stdio=new CodexStdio(newer.endpoint);await once(stdio,'open');
 old.lease.close();expect(stdio.identity()?.generation).toBe(newer.epoch);expect(newer.stops()).toBe(0);
 stdio.terminate();await stdio.stopped;
});
