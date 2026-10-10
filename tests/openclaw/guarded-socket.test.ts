import {once} from 'node:events';
import {expect,test} from 'vitest';
import {WebSocketServer} from 'ws';
import {OpenClawGuardedSocket} from '../../apps/gateway/src/adapters/openclaw-guarded-socket.js';
async function fixture(){const server=new WebSocketServer({host:'127.0.0.1',port:0,perMessageDeflate:false});await once(server,'listening');const received:string[]=[];server.on('connection',s=>s.on('message',x=>received.push(x.toString())));const connected=once(server,'connection');const socket=new OpenClawGuardedSocket(`ws://127.0.0.1:${(server.address() as {port:number}).port}`,()=>{},()=>{});await socket.open(new AbortController().signal);const [peer]=await connected;return {socket,peer,received,async close(){await socket.close();for(const c of server.clients)c.terminate();await new Promise<void>(resolve=>server.close(()=>resolve()));}};}
test('UPGRADE.T08.960 real websocket final authority rejects before any denied frame',async()=>{const f=await fixture();try{expect(()=>f.socket.write('denied',()=>{throw Error('revoked');})).toThrow('revoked');f.socket.write('marker',write=>write());await expect.poll(()=>f.received).toEqual(['marker']);}finally{await f.close();}});
test('UPGRADE.T08.961 delayed write callback cannot escape synchronous authority scope',async()=>{const f=await fixture();let late=()=>{};try{expect(()=>f.socket.write('denied',write=>{late=write;})).toThrow('not_authorized');expect(()=>late()).toThrow('scope_invalid');f.socket.write('marker',write=>write());await expect.poll(()=>f.received).toEqual(['marker']);await f.socket.close();expect(()=>f.socket.write('replay',write=>write())).toThrow('retired');}finally{await f.close();}});

test('UPGRADE.T08.962 actual paused peer creates backpressure; no later task is queued or replayed',async()=>{const f=await fixture();try{
 const raw=(f.peer as unknown as {_socket:{pause():void;resume():void}})._socket;raw.pause();
 const payload='x'.repeat(60000);let sent=0;
 for(;sent<128&&f.socket.bufferedBytes===0;sent++)f.socket.write(payload,write=>write());
 expect(f.socket.bufferedBytes).toBeGreaterThan(0);let entered=false;
 expect(()=>f.socket.write('denied-after-pressure',write=>{entered=true;write();})).toThrow('backpressure');expect(entered).toBe(false);
 raw.resume();await expect.poll(()=>f.received.length).toBe(sent);
 await expect.poll(()=>f.socket.bufferedBytes).toBe(0);
 f.socket.write('marker',write=>write());await expect.poll(()=>f.received.at(-1)).toBe('marker');expect(f.received).not.toContain('denied-after-pressure');
 }finally{await f.close();}});
