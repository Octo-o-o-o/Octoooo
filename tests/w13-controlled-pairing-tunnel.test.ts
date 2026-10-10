import type {Socket} from 'node:net';
import {it,expect} from 'vitest';
import {createServer as tlsServer} from 'node:https';
import {request} from 'node:http';
import {connect as tlsConnect} from 'node:tls';
import {publicTlsFixture} from './w13-public-tls-fixture.js';
import {ControlledPairingTunnel,pairingClientHello} from '../apps/gateway/src/gateway/controlled-host/controlled-pairing-tunnel.js';

it('UPGRADE.T06.400 actual end-to-end TLS auth tunnel restricts SNI and closes on pairing cancellation',async()=>{
 const {cert,key}=publicTlsFixture('auth.openai.com');
 let received=0,checks=0;const controller=new AbortController();
 const upstream=tlsServer({cert,key},(_req,res)=>{received++;res.writeHead(200,{'Content-Type':'text/plain'});res.end('public native pairing transport fixture');});
 upstream.on('tlsClientError',()=>{});
 await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));const address=upstream.address();if(!address||typeof address==='string')throw Error('fixture');const port=address.port;
 class FixtureTunnel extends ControlledPairingTunnel{protected override async destination(){return {address:'127.0.0.1',port};}}
 const tunnel=new FixtureTunnel(write=>{if(controller.signal.aborted)throw Error('pair cancelled');checks++;write();},controller.signal);
 await new Promise<void>(resolve=>tunnel.server.listen(0,'127.0.0.1',resolve));const local=tunnel.server.address();if(!local||typeof local==='string')throw Error('fixture');
 try{
  const socket=await new Promise<Socket>((resolve,reject)=>{const req=request({host:'127.0.0.1',port:local.port,method:'CONNECT',path:'auth.openai.com:443',headers:{Host:'auth.openai.com:443'}});req.once('connect',(_res,s)=>resolve(s));req.once('error',reject);req.end();});
  const client=tlsConnect({socket,servername:'auth.openai.com',ca:cert,rejectUnauthorized:true});
  const output=await new Promise<string>((resolve,reject)=>{const chunks:Buffer[]=[];client.on('secureConnect',()=>client.write('GET /public-fixture HTTP/1.1\r\nHost: auth.openai.com\r\nConnection: close\r\n\r\n'));client.on('data',x=>chunks.push(Buffer.from(x)));client.on('end',()=>resolve(Buffer.concat(chunks).toString()));client.on('error',reject);});
  expect(output).toContain('public native pairing transport fixture');expect(received).toBe(1);expect(checks).toBeGreaterThan(3);
  controller.abort();expect(tunnel.server.listening).toBe(false);
 }finally{tunnel.close();await new Promise<void>(resolve=>upstream.close(()=>resolve()));}
});
it('UPGRADE.T06.401 auth ClientHello parser refuses non-TLS and truncated/oversized records',()=>{
 expect(pairingClientHello(Buffer.from([22,3]))).toBe('incomplete');
 expect(()=>pairingClientHello(Buffer.from('GET / HTTP/1.1\r\n'))).toThrow();
 expect(()=>pairingClientHello(Buffer.from([22,3,3,255,255]))).toThrow();
});
it('UPGRADE.T06.410 real TLS client with alternate SNI never reaches the fixed upstream',async()=>{
 const {cert,key}=publicTlsFixture('auth.openai.com');
 let connections=0;
 const upstream=tlsServer({cert,key});upstream.on('connection',()=>connections++);upstream.on('tlsClientError',()=>{});
 await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));const address=upstream.address();if(!address||typeof address==='string')throw Error('fixture');const port=address.port;
 class FixtureTunnel extends ControlledPairingTunnel{protected override async destination(){return {address:'127.0.0.1',port};}}
 const tunnel=new FixtureTunnel(write=>write(),new AbortController().signal);
 await new Promise<void>(resolve=>tunnel.server.listen(0,'127.0.0.1',resolve));const local=tunnel.server.address();if(!local||typeof local==='string')throw Error('fixture');
 try{
  const socket=await new Promise<Socket>((resolve,reject)=>{const req=request({host:'127.0.0.1',port:local.port,method:'CONNECT',path:'auth.openai.com:443',headers:{Host:'auth.openai.com:443'}});req.once('connect',(_res,s)=>resolve(s));req.once('error',reject);req.end();});
  const client=tlsConnect({socket,servername:'attacker.invalid',ca:cert,rejectUnauthorized:true});
  const outcome=await new Promise<string>(resolve=>{client.once('secureConnect',()=>resolve('unexpected TLS established'));client.once('error',()=>resolve('rejected'));client.once('close',()=>resolve('rejected'));});
  expect(outcome).toBe('rejected');expect(connections).toBe(0);
 }finally{tunnel.close();await new Promise<void>(resolve=>upstream.close(()=>resolve()));}
});
