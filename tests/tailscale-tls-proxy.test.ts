import {it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:https';
import {createServer as netServer} from 'node:net';
import {WebSocket,WebSocketServer} from 'ws';
import {mkdtempSync,rmSync} from '../src/test-support/fs-fixtures.js';
import {parseDesktopTls} from '../apps/gateway/src/desktop-tls.js';
import {startTailscaleTlsProxy} from '../apps/gateway/src/tailscale-tls-proxy.js';
it('Serve bridge streams HTTP and WebSockets but sends no credentials to a replacement TLS server',async()=>{
 const root=mkdtempSync(join(tmpdir(),'anyvia-proxy-'));
 const cert=(name:string)=>{const key=join(root,name+'.key'),cert=join(root,name+'.pem');execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=Anyvia-test','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:FALSE'],{stdio:'ignore'});return parseDesktopTls({key:readFileSync(key,'utf8'),cert:readFileSync(cert,'utf8')});};
 const tls=cert('own'),other=cert('other');let requests=0;
 const upstream=createServer(tls,(req,res)=>{expect(req.headers['tailscale-user-login']).toBeUndefined();req.pipe(res);});
 const sockets=new WebSocketServer({server:upstream});sockets.on('connection',socket=>socket.on('message',data=>socket.send(data)));
 await new Promise<void>(r=>upstream.listen(0,'127.0.0.1',r));const upstreamPort=(upstream.address() as {port:number}).port;
 const reservation=netServer();await new Promise<void>(r=>reservation.listen(0,'127.0.0.1',r));const port=(reservation.address() as {port:number}).port;await new Promise<void>(r=>reservation.close(()=>r()));
 const proxy=await startTailscaleTlsProxy(port,upstreamPort,tls);let replacement:ReturnType<typeof createServer>|undefined;
 try{
  const response=await fetch(`http://127.0.0.1:${port}/stream`,{method:'POST',headers:{'tailscale-user-login':'untrusted'},body:'x'.repeat(5*1024*1024)});expect((await response.text()).length).toBe(5*1024*1024);
  const socket=new WebSocket(`ws://127.0.0.1:${port}/socket`);await new Promise<void>((resolve,reject)=>{socket.on('error',reject);socket.on('open',()=>socket.send('fixture'));socket.on('message',data=>{expect(data.toString()).toBe('fixture');socket.close();resolve();});});
  for(const socket of sockets.clients)socket.terminate();await new Promise<void>(r=>sockets.close(()=>r()));upstream.closeAllConnections();await new Promise<void>(r=>upstream.close(()=>r()));
  replacement=createServer(other,(_req,res)=>{requests++;res.end('unexpected');});await new Promise<void>(r=>replacement!.listen(upstreamPort,'127.0.0.1',r));
  expect((await fetch(`http://127.0.0.1:${port}/`,{headers:{authorization:'Bearer synthetic-secret'}})).status).toBe(502);expect(requests).toBe(0);
 }finally{await proxy.close();upstream.closeAllConnections();upstream.close();replacement?.closeAllConnections();replacement?.close();rmSync(root,{recursive:true,force:true});}
},30000);
