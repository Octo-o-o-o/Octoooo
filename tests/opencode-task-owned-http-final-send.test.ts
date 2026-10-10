import {test,expect} from "vitest";
import {createServer} from "node:http";
import {OpenCodeOwnedHttp} from "../apps/gateway/src/adapters/opencode-owned-http.js";
test("UPGRADE.T08.900 revocation before owned socket connects prevents every effect byte",async()=>{
 let requests=0,revoked=false,consumed=0;const server=createServer((req,res)=>{requests++;req.resume();res.writeHead(204);res.end();});await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));
 const port=(server.address() as {port:number}).port;const client=new OpenCodeOwnedHttp({port,authorization:()=>"Basic c3ludGhldGljOnRlc3Q=",assertCurrent(){if(revoked)throw Error("source revoked");}});
 try{const cmd=client.prepare("v2.session.permission.reply",{sessionID:"ses_test",requestID:"per_test"},{reply:"reject"});const outcome=client.send(cmd,new AbortController().signal,()=>{consumed++;}).catch(e=>e);revoked=true;await outcome;await new Promise(r=>setTimeout(r,100));expect(requests).toBe(0);expect(consumed).toBe(0);}finally{await new Promise<void>(r=>server.close(()=>r()));}
});
test("UPGRADE.T08.901 exact connected owned request consumes once and preserves source acceptance only",async()=>{
 const bodies:string[]=[];const server=createServer((req,res)=>{let data="";req.on("data",v=>data+=v);req.on("end",()=>{bodies.push(data);res.writeHead(204);res.end();});});await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));let consumed=0;
 const client=new OpenCodeOwnedHttp({port:(server.address() as {port:number}).port,authorization:()=>"Basic c3ludGhldGljOnRlc3Q=",assertCurrent(){}});
 try{const cmd=client.prepare("v2.session.permission.reply",{sessionID:"ses_test",requestID:"per_test"},{reply:"reject"});expect(await client.send(cmd,new AbortController().signal,()=>{consumed++;})).toEqual({ok:true,value:null});expect(consumed).toBe(1);expect(bodies).toEqual(['{"reply":"reject"}']);expect(()=>client.send(cmd,new AbortController().signal,()=>{consumed++;})).toThrow();}finally{await new Promise<void>(r=>server.close(()=>r()));}
});

test("UPGRADE.T08.903 delayed or repeated final-write closures cannot acquire native bytes",async()=>{
 let requests=0;const server=createServer((req,res)=>{requests++;req.resume();res.writeHead(204);res.end();});await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));const client=new OpenCodeOwnedHttp({port:(server.address() as {port:number}).port,authorization:()=>"Basic c3ludGhldGljOnRlc3Q=",assertCurrent(){}});let later:(()=>void)|undefined;
 try{const cmd=client.prepare("v2.session.permission.reply",{sessionID:"ses_test",requestID:"per_test"},{reply:"reject"});await expect(client.sendAuthorized(cmd,new AbortController().signal,write=>{later=write;})).rejects.toThrow();expect(()=>later!()).toThrow("synchronous");await new Promise(r=>setTimeout(r,50));expect(requests).toBe(0);}finally{await new Promise<void>(r=>server.close(()=>r()));}
});
