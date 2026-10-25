import {expect,it} from 'vitest';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {request} from 'node:https';
import {HostError} from '@anyvia/contracts/host';
import {PersonalExecutionHostControl} from '../apps/gateway/src/gateway/personal-execution-host-control.js';
import {PasskeySessions} from '../apps/gateway/src/adapters/host-transport/passkey.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';
import {verifyPersonalHostBootstrap} from '@anyvia/contracts/host-bootstrap';

async function fixture(){
  const root=mkdtempSync(join(tmpdir(),'personal-host-control-'));ensurePrivateDirectory(root);const f=await originalExecutionFixture();let available=true,checks=0;
  const resources={home:root,installationId:'PUBLIC-host-installation',tenant:f.scope.tenant,database:f.ex.database,encryption:f.encryption,signing:f.ex.signing.privateKey,sessions:new PasskeySessions(f.ex.database,{origin:'http://localhost:18787',rp_id:'localhost'}),integration:f.execution,commands:f.commands,recovery:{assertFresh:async()=>{checks++;if(!available)throw new HostError('RESTORE_QUARANTINED');},append:async()=>({sequence:'0',digest:'PUBLIC-component-only'}),read:async()=>({complete:true,sequence:'0',records:[]})}};
  return{root,f,resources,setAvailable:(value:boolean)=>{available=value;},checks:()=>checks,close:async()=>{await f.close();rmSync(root,{recursive:true,force:true});}};
}
async function health(address:{host:string;port:number},certificate:string){return new Promise<number>((resolve,reject)=>{const req=request({hostname:address.host,port:address.port,path:'/health',ca:certificate,rejectUnauthorized:true,agent:false},res=>{res.resume();res.once('end',()=>resolve(res.statusCode!));});req.setTimeout(3000,()=>req.destroy(Error('health timeout')));req.once('error',reject);req.end();});}

it('owns an actual TLS listener, retains its exact private configuration and reuses it only with fresh recovery',async()=>{
  const f=await fixture();let control=new PersonalExecutionHostControl(f.resources);
  try{
    await control.restore();expect(control.status().state).toBe('not_configured');expect(f.checks()).toBe(0);
    let authorizations=0;const identity=await control.start({bind:'127.0.0.1',port:0},async()=>{authorizations++;await f.resources.recovery.assertFresh();});expect(authorizations).toBe(3);expect(identity.address!.port).toBeGreaterThan(0);
    expect(validOwnerHttpContract('personal-execution',identity)).toBe(true);expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',identity,JSON.stringify({action:'hosts.start',network:{bind:'127.0.0.1',port:0}}))).toBe(true);
    expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',identity,JSON.stringify({action:'hosts.start',network:{bind:'::1',port:0}}))).toBe(false);
    expect(validOwnerHttpContract('personal-execution',{...control.status(),addresses:['127.0.0.1']})).toBe(true);expect(validOwnerHttpContract('personal-execution',{...identity,privateKey:'PUBLIC forbidden field'})).toBe(false);
    expect(await health(identity.address!,identity.certificate)).toBe(200);
    const exported=control.current().bootstrap({tenantId:f.f.scope.tenant,actorId:f.f.scope.actor,deviceId:f.f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'});
    expect(verifyPersonalHostBootstrap(exported.bootstrap,identity.fingerprint)).toMatchObject({gatewayUrl:'https://127.0.0.1:'+identity.address!.port,tenantId:f.f.scope.tenant,ticketIssuer:{kid:identity.installationId}});
    expect(validOwnerHttpContract('personal-execution',exported)).toBe(true);expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',exported,JSON.stringify({action:'hosts.bootstrap'}))).toBe(true);
    expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',exported,JSON.stringify({action:'hosts.list'}))).toBe(false);
    expect(()=>control.current().bootstrap({tenantId:'another-tenant',actorId:f.f.scope.actor,deviceId:f.f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'})).toThrow('AUTH_REVOKED');
    const bytes=readFileSync(join(f.root,'host-listener.json'),'utf8');expect(JSON.parse(bytes)).toMatchObject({bind:'127.0.0.1',port:identity.address!.port});
    await expect(control.start({bind:'::1',port:0},async()=>{})).rejects.toThrow('TARGET_CHANGED');
    expect(f.f.ex.raw.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual({n:0});
    await control.close();await expect(health(identity.address!,identity.certificate)).rejects.toThrow();
    control=new PersonalExecutionHostControl(f.resources);f.setAvailable(false);await control.restore();expect(control.status()).toMatchObject({state:'unavailable',identity:null,reason:'RESTORE_QUARANTINED'});expect(readFileSync(join(f.root,'host-listener.json'),'utf8')).toBe(bytes);
    f.setAvailable(true);await control.resumeConfigured(()=>f.resources.recovery.assertFresh());expect(control.status().state).toBe('listening');expect(control.current().publicIdentity()).toEqual(identity);expect(await health(identity.address!,identity.certificate)).toBe(200);
  }finally{await control.close();await f.close();}
});

it('rechecks after asynchronous PKI preparation and rejects a concurrent or revoked start before listening',async()=>{
  const f=await fixture(),control=new PersonalExecutionHostControl(f.resources);let release!:()=>void,started!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;}),entered=new Promise<void>(resolve=>{started=resolve;});let checks=0;
  try{
    const first=control.start({bind:'127.0.0.1',port:0},async()=>{checks++;if(checks===1){started();await held;}else throw new HostError('AUTH_REVOKED');});
    await entered;await expect(control.start({bind:'::1',port:0},async()=>{})).rejects.toThrow('FENCE_STALE');release();
    await expect(first).rejects.toThrow('AUTH_REVOKED');expect(checks).toBe(2);expect(control.status()).toMatchObject({state:'unavailable',identity:null,reason:'AUTH_REVOKED'});expect(existsSync(join(f.root,'host-listener.json'))).toBe(false);
    expect(f.f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{release();await control.close();await f.close();}
});

it('does not retain a restorable first listener configuration when the last authorization rejects',async()=>{
  const f=await fixture();let control=new PersonalExecutionHostControl(f.resources),checks=0;
  try{
    await expect(control.start({bind:'127.0.0.1',port:0},async()=>{if(++checks===3)throw new HostError('AUTH_REVOKED');})).rejects.toThrow('AUTH_REVOKED');
    expect(checks).toBe(3);expect(control.status().identity).toBeNull();
    expect(existsSync(join(f.root,'host-listener.json'))).toBe(false);
    await control.close();control=new PersonalExecutionHostControl(f.resources);await control.restore();
    expect(control.status().state).toBe('not_configured');
  }finally{await control.close();await f.close();}
});

it('publishes configuration through the final committing fence and reports an unknown commit as unavailable',async()=>{
  const f=await fixture();let control=new PersonalExecutionHostControl(f.resources);
  try{
    await expect(control.resumeConfigured(async()=>{})).rejects.toThrow('CAPABILITY_UNVERIFIED');
    await expect(control.start({bind:'127.0.0.1',port:0},async()=>{},async()=>{throw new HostError('AUTH_REVOKED');})).rejects.toThrow('AUTH_REVOKED');
    expect(existsSync(join(f.root,'host-listener.json'))).toBe(false);
    await expect(control.start({bind:'127.0.0.1',port:0},async()=>{},async complete=>{complete();throw new HostError('DELIVERY_UNKNOWN');})).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(existsSync(join(f.root,'host-listener.json'))).toBe(true);expect(control.status()).toMatchObject({state:'unavailable',identity:null,reason:'DELIVERY_UNKNOWN'});expect(()=>control.current()).toThrow('CAPABILITY_UNVERIFIED');
    await control.close();control=new PersonalExecutionHostControl(f.resources);await control.restore();expect(control.status().state).toBe('listening');
  }finally{await control.close();await f.close();}
});
