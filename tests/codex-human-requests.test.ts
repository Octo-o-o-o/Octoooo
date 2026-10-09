import {expect,it} from "vitest";
import {CodexHumanRequests} from "../apps/gateway/src/adapters/codex-human-requests.js";
const request=(id:string|number=1,command="echo sample")=>({id,method:"item/commandExecution/requestApproval",params:{threadId:"thread",turnId:"turn",itemId:"item",startedAtMs:1,command,cwd:"/isolated"}});
it("UPGRADE.T03.490 native response preserves typed JSON-RPC id and cleared is not execution",async()=>{
 const wires:string[]=[],channel=new CodexHumanRequests((wire,cb)=>{wires.push(wire);cb();});channel.receive(request("1"));channel.receive(request(1));expect(channel.snapshot().requests).toHaveLength(2);
 const original=channel.snapshot().requests[0]!;expect(await channel.respond(original.ref,{decision:"decline"})).toEqual({state:"sent",execution:"unknown"});expect(JSON.parse(wires[0]!)).toEqual({id:"1",result:{decision:"decline"}});
 channel.receive({method:"serverRequest/resolved",params:{threadId:"thread",requestId:"1"}});expect(channel.snapshot().requests[0]).toMatchObject({state:"cleared",outcome:"unknown"});
 channel.receive({method:"item/completed",params:{threadId:"thread",turnId:"turn",item:{id:"item",type:"commandExecution",status:"declined"}}});expect(channel.snapshot().requests[0]?.outcome).toBe("declined");channel.close();
});
it("UPGRADE.T03.491 native effect revision, unavailable context and expanded permissions cannot reuse approval",async()=>{
 const wires:string[]=[],channel=new CodexHumanRequests((wire,cb)=>{wires.push(wire);cb();});channel.receive(request());const ref=channel.snapshot().requests[0]!.ref;channel.receive(request(1,"echo different"));await expect(channel.respond(ref,{decision:"accept"})).rejects.toThrow("版本");
 const latest=channel.snapshot().requests[0]!.ref;await expect(channel.respond(latest,{decision:"acceptForSession"})).rejects.toThrow("会话级");expect(wires).toHaveLength(0);
 channel.receive({id:2,method:"item/fileChange/requestApproval",params:{threadId:"thread",turnId:"turn",itemId:"file",startedAtMs:1}});await expect(channel.respond(channel.snapshot().requests[1]!.ref,{decision:"accept"})).rejects.toThrow("上下文");channel.close();
});
it("UPGRADE.T03.492 write failure remains unknown and cannot replay; other source answer wins",async()=>{
 let writes=0;const channel=new CodexHumanRequests((_wire,cb)=>{writes++;cb(new Error("pipe failed"));});channel.receive(request());const ref=channel.snapshot().requests[0]!.ref;await expect(channel.respond(ref,{decision:"accept"})).rejects.toThrow("未知");await expect(channel.respond(ref,{decision:"accept"})).rejects.toThrow();expect(writes).toBe(1);expect(channel.snapshot().requests[0]?.state).toBe("unknown");
 channel.receive(request(2));const other=channel.snapshot().requests[1]!.ref;channel.receive({method:"serverRequest/resolved",params:{threadId:"thread",requestId:2}});await expect(channel.respond(other,{decision:"decline"})).rejects.toThrow();expect(writes).toBe(1);channel.close();
});


it("UPGRADE.T03.493 actual loopback websocket carries synthetic server request and exact response",async()=>{
 const {WebSocketServer,WebSocket}=await import("ws"),server=new WebSocketServer({host:"127.0.0.1",port:0});await new Promise<void>(resolve=>server.once("listening",resolve));const address=server.address();if(typeof address==="string"||!address)throw new Error("missing address");
 let receive!:(v:unknown)=>void;const sent=new Promise<unknown>(resolve=>{receive=resolve;});server.on("connection",socket=>{socket.on("message",raw=>receive(JSON.parse(raw.toString())));socket.send(JSON.stringify(request("approval-wire")));});
 const socket=new WebSocket(`ws://127.0.0.1:${address.port}`),channel=new CodexHumanRequests((wire,cb)=>socket.send(wire,cb));
 const pending=new Promise<void>((resolve,reject)=>{socket.once("error",reject);socket.on("message",raw=>{channel.receive(JSON.parse(raw.toString()));resolve();});});
 try{await pending;const r=channel.snapshot().requests[0]!;await channel.respond(r.ref,{decision:"decline"});expect(await sent).toEqual({id:"approval-wire",result:{decision:"decline"}});expect(channel.snapshot().requests[0]).toMatchObject({state:"sent",outcome:"unknown"});}
 finally{channel.close();socket.terminate();for(const client of server.clients)client.terminate();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

it("UPGRADE.T03.499 stopped native channel cancels a stalled write and clears plaintext snapshot",async()=>{
 const channel=new CodexHumanRequests(()=>undefined);channel.receive(request());const pending=channel.respond(channel.snapshot().requests[0]!.ref,{decision:"decline"});channel.close();await expect(pending).rejects.toThrow("未知");expect(channel.snapshot().requests).toHaveLength(0);
});
it("UPGRADE.T03.507 unrelated turn completion cannot clear pending approval and failing observer cannot strand close",async()=>{const channel=new CodexHumanRequests(()=>undefined);channel.receive({id:"request",method:"item/commandExecution/requestApproval",params:{threadId:"thread",turnId:"turn",itemId:"item",startedAtMs:1,command:"isolated"}});channel.receive({method:"turn/completed",params:{threadId:"thread",turn:{id:"another-turn"}}});expect(channel.snapshot().requests[0]!.state).toBe("pending");const ref=channel.snapshot().requests[0]!.ref,pending=channel.respond(ref,{decision:"decline"});channel.subscribe(()=>{throw new Error("fixture observer failed");});channel.close();await expect(pending).rejects.toThrow("未知");expect(channel.snapshot().requests).toEqual([]);});
import {CodexControl} from "../apps/gateway/src/adapters/codex-control.js";
import {pathToFileURL} from "node:url";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {mkdtempSync,mkdirSync,realpathSync,writeFileSync,readFileSync,rmSync} from "../src/test-support/fs-fixtures.js";
it("UPGRADE.T03.508 actual owned stdio connector writes native JSON-RPC decision; synthetic child is transport evidence only",{timeout:15000},async()=>{const dir=realpathSync(mkdtempSync(join(tmpdir(),"human-stdio-"))),home=join(dir,"home"),cwd=join(dir,"cwd"),receipt=join(dir,"response.json");let control:CodexControl|undefined;try{mkdirSync(home,{mode:0o700});mkdirSync(cwd,{mode:0o700});writeFileSync(join(home,"config.toml"),"",{mode:0o600});const executable=join(dir,process.platform==="win32"?"codex.exe":"codex");writeFileSync(executable,'#!'+process.execPath+'\n'+`
const readline=require('node:readline'),fs=require('node:fs');
readline.createInterface({input:process.stdin}).on('line',line=>{const frame=JSON.parse(line);if(frame.method==='initialize')process.stdout.write(JSON.stringify({id:frame.id,result:{}})+'\\n');if(frame.method==='initialized')process.stdout.write(JSON.stringify({id:'approval-original',method:'item/commandExecution/requestApproval',params:{threadId:'thread',turnId:'turn',itemId:'item',startedAtMs:1,command:'synthetic-no-execution'}})+'\\n');if(frame.id==='approval-original'&&frame.result){fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify(frame));process.stdout.write(JSON.stringify({method:'serverRequest/resolved',params:{threadId:'thread',requestId:frame.id}})+'\\n');}});
`,{mode:0o700});const profile=join(dir,"profile.json");writeFileSync(profile,JSON.stringify({home,cwd,executable,nativeHumanRequests:true}),{mode:0o600});control=new CodexControl(pathToFileURL(profile).href.replace(/^file:/,"stdio:"));const channel=control.humanRequests!;await expect.poll(()=>channel.snapshot().requests.length).toBe(1);await channel.respond(channel.snapshot().requests[0]!.ref,{decision:"decline"});await expect.poll(()=>channel.snapshot().requests[0]!.state).toBe("cleared");expect(JSON.parse(readFileSync(receipt,"utf8"))).toEqual({id:"approval-original",result:{decision:"decline"}});expect(channel.snapshot().requests[0]!.outcome).toBe("unknown");}finally{control?.close();await control?.stopped;rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50});}});
