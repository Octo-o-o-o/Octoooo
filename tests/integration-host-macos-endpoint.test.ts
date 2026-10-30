import {chmodSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {discoverOctodeskIntegrationEndpoint} from '../apps/agent-host/src/octodesk-endpoint-discovery.js';

it.skipIf(process.platform!=='darwin')('resolves only the actual macOS system tmp alias without rewriting the public locator or accepting other links',async()=>{
  const aliasHome=mkdtempSync('/tmp/anyvia-discovery-'),home=realpathSync(aliasHome),endpoint=join(aliasHome,'native.sock'),socket=createServer(),path=join(home,'cli-control.handshake.json');
  const locator={socket:endpoint,version:1,pid:process.pid,brandId:'octodesk',startedAt:new Date().toISOString()};
  const publish=(address:string)=>writeFileSync(path,JSON.stringify({...locator,socket:address}),{mode:0o600});
  try{
    await new Promise<void>((resolve,reject)=>{socket.once('error',reject);socket.listen(endpoint,resolve);});chmodSync(endpoint,0o600);publish(endpoint);
    const before=readFileSync(path);
    expect(discoverOctodeskIntegrationEndpoint(home)).toEqual({endpoint:join(home,'native.sock'),brandId:'octodesk',pid:process.pid,startedAt:locator.startedAt});
    expect(readFileSync(path).equals(before)).toBe(true);
    chmodSync(endpoint,0o666);expect(()=>discoverOctodeskIntegrationEndpoint(home)).toThrow('AUTH_REVOKED');chmodSync(endpoint,0o600);
    const leaf=join(aliasHome,'linked.sock');symlinkSync(endpoint,leaf);publish(leaf);expect(()=>discoverOctodeskIntegrationEndpoint(home)).toThrow('AUTH_REVOKED');
    const parent=join(aliasHome,'linked-parent');symlinkSync(home,parent);publish(join(parent,'native.sock'));expect(()=>discoverOctodeskIntegrationEndpoint(home)).toThrow('AUTH_REVOKED');
    publish(aliasHome+'/../'+aliasHome.split('/').at(-1)+'/native.sock');expect(()=>discoverOctodeskIntegrationEndpoint(home)).toThrow('AUTH_REVOKED');
    publish(endpoint);expect(()=>discoverOctodeskIntegrationEndpoint(aliasHome)).toThrow('AUTH_REVOKED');
    const regular=join(aliasHome,'regular-file');writeFileSync(regular,'not a socket',{mode:0o600});publish(regular);expect(()=>discoverOctodeskIntegrationEndpoint(home)).toThrow('AUTH_REVOKED');
    writeFileSync(path,JSON.stringify({...locator,pid:2147483647}),{mode:0o600});expect(()=>discoverOctodeskIntegrationEndpoint(home)).toThrow('NODE_UNAVAILABLE');
    publish(join(home,'native.sock'));expect(discoverOctodeskIntegrationEndpoint(home).endpoint).toBe(join(home,'native.sock'));
  }finally{await new Promise<void>(resolve=>socket.close(()=>resolve()));rmSync(home,{recursive:true,force:true});}
});
