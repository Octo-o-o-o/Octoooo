import {expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {request} from 'node:https';
import {WebSocket} from 'ws';
import {hostFrames,HostFrameAssembler} from '@anyvia/contracts/host-frames';
import {HostDeliveryReader} from '../apps/gateway/src/adapters/host-transport/delivery.js';
import {readHostFile} from '../apps/agent-host/src/private-file.js';
import {resolveHostTransportCertificate} from '../apps/agent-host/src/host-enrollment.js';
import {enrolledIntegrationHostFixture} from './helpers/integration-host-pairing-fixture.js';

it('real certified Gateway socket stays presence-only and never polls legacy delivery or ACKs old receipts',async()=>{
  const f=await enrolledIntegrationHostFixture(),windows=vi.spyOn(HostDeliveryReader.prototype,'windows'),poll=vi.spyOn(HostDeliveryReader.prototype,'poll');
  let socket:WebSocket|undefined;
  try{
    const config=JSON.parse(readHostFile(join(f.home,'host-config.json')).toString('utf8')),hello={...config.transport.hello,boot_id:randomUUID(),telemetry:false};
    f.execution.restrictHostPolling({tenantId:hello.tenant_id,hostId:hello.node_id,effectId:'integration:'+'e'.repeat(64),operationId:randomUUID(),assertCurrent:()=>{}});
    const tls={key:readHostFile(config.transport.key),ca:readHostFile(config.transport.ca,false),cert:readHostFile(resolveHostTransportCertificate(config),false),rejectUnauthorized:true,minVersion:'TLSv1.3' as const};
    const u=new URL('/v1/execution/host/ws',config.transport.gateway);u.protocol='wss:';
    socket=new WebSocket(u,{...tls,headers:{'x-anyvia-tenant':hello.tenant_id,'x-anyvia-node':hello.node_id}});
    const messages:Array<Record<string,unknown>>=[],assembler=new HostFrameAssembler();
    const welcome=await new Promise<Record<string,unknown>>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('PUBLIC welcome timeout')),5000);socket!.once('error',reject);
      socket!.once('open',()=>{for(const frame of hostFrames(hello,randomUUID()))socket!.send(frame);});
      socket!.on('message',bytes=>{const v=assembler.accept(Buffer.from(bytes.toString()),Date.now()) as Record<string,unknown>|null;if(!v)return;messages.push(v);if(v.kind==='welcome'){clearTimeout(timer);resolve(v);}});
    });
    socket.send(JSON.stringify({kind:'heartbeat',connection_epoch:welcome.connection_epoch}));
    await new Promise(r=>setTimeout(r,800));expect(messages.map(v=>v.kind)).toEqual(['welcome']);expect(windows).not.toHaveBeenCalled();expect(poll).not.toHaveBeenCalled();
    const status=await new Promise<number>((resolve,reject)=>{const req=request(new URL('/v1/execution/host/poll',config.transport.gateway),{...tls,headers:{'x-anyvia-tenant':hello.tenant_id,'x-anyvia-node':hello.node_id,'x-anyvia-epoch':String(welcome.connection_epoch)}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode!));});req.once('error',reject);req.end();});
    expect(status).toBe(403);expect(poll).not.toHaveBeenCalled();
    const closed=new Promise<number>(resolve=>socket!.once('close',code=>resolve(code)));
    socket.send(JSON.stringify({kind:'receipt.acks',connection_epoch:welcome.connection_epoch,journal_seqs:['PUBLIC-old-position']}));
    expect(await closed).toBe(4403);
  }finally{socket?.close();windows.mockRestore();poll.mockRestore();await f.close();}
});
