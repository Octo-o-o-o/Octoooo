import { expect, test } from "vitest";
import type WebSocket from "ws";
import { ExecutionServer, type ExecutionServerDependencies } from "../apps/gateway/src/adapters/host-transport/server.js";

test("a blocked tenant scan cannot hold a newly committed wake for another tenant", async () => {
  let release!: () => void, scanned!: () => void, delivered!: () => void, pending=false, polls=0;
  const held=new Promise<void>(done=>{release=done;}), firstB=new Promise<void>(done=>{scanned=done;}), progressed=new Promise<void>(done=>{delivered=done;});
  const delivery={windows:async(scope:{tenant:string},connections:Array<{node:string}>)=>{
    if(scope.tenant==="tenant-a")await held;
    const result=connections.map(connection=>({node:connection.node,active:true,pending:scope.tenant==="tenant-b"&&pending,prepares:[]}));
    if(scope.tenant==="tenant-b")scanned();return result;
  },poll:async(scope:{tenant:string},node:string,epoch:string,stream:string,cursor:string)=>{
    expect(scope.tenant).toBe("tenant-b");expect([node,epoch,stream,cursor]).toEqual(["node-a","1","down-b","0"]);polls++;delivered();return [];
  }};
  const server=new ExecutionServer({} as ConstructorParameters<typeof ExecutionServer>[0],{delivery} as unknown as ExecutionServerDependencies);
  for(const suffix of ["a","b"]){const tenant=`tenant-${suffix}`;server["connections"].set(`${tenant}:node-a`,{identity:{tenant,node:"node-a",generation:"1",certificateThumbprint:"synthetic"},epoch:"1",stream:`down-${suffix}`,cursor:"0",socket:{bufferedAmount:0,readyState:1,send:()=>{},close:()=>{}}as unknown as WebSocket});}
  const first=server["pump"]();
  try{
    await firstB;pending=true;server.wake("tenant-b","node-a");
    const result=await Promise.race([progressed.then(()=>true),new Promise<boolean>(done=>setTimeout(()=>done(false),150))]);
    expect(result,"tenant-b must reach its own fresh authorized poll before tenant-a's held read returns").toBe(true);expect(polls).toBe(1);
  }finally{release();await first;await server.stop();}
});

test("wakes during one tenant's held read coalesce without overlapping its pump", async () => {
  let release!:()=>void, entered!:()=>void, done!:()=>void, active=0, peak=0, calls=0;
  const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;}),drained=new Promise<void>(resolve=>{done=resolve;});
  const delivery={windows:async()=>{calls++;active++;peak=Math.max(peak,active);try{if(calls===1){entered();await gate;}else done();return[{node:"node-a",active:true,pending:false,prepares:[]}];}finally{active--;}}};
  const server=new ExecutionServer({}as ConstructorParameters<typeof ExecutionServer>[0],{delivery}as unknown as ExecutionServerDependencies);
  server["connections"].set("tenant-a:node-a",{identity:{tenant:"tenant-a",node:"node-a",generation:"1",certificateThumbprint:"synthetic"},epoch:"1",stream:"down",cursor:"0",socket:{bufferedAmount:0,readyState:1,send:()=>{},close:()=>{}}as unknown as WebSocket});
  const first=server["pump"]();
  try{
    await started;for(let index=0;index<40;index++)server.wake("tenant-a","node-a");expect(calls).toBe(1);expect(peak).toBe(1);
    release();await drained;await first;expect(calls).toBe(2);expect(peak).toBe(1);
  }finally{release();await first;await server.stop();}
});
