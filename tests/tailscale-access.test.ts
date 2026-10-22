import {expect,it} from 'vitest';
import {tailscalePlan} from '../apps/gateway/src/tailscale-access.js';
const status={BackendState:'Running',Self:{ID:'fixture-device',DNSName:'fixture.tail.example.'}},target='http://127.0.0.1:8787';
it('Tailscale plan distinguishes own tailnet service, foreign service and public exposure',()=>{
 expect(tailscalePlan(status,{},443,target,null)).toMatchObject({visibility:'tailnet-only',owned:false,requiresLoginOnNewMachine:true});
 const serve={Web:{'fixture.tail.example:443':{Handlers:{'/':{Proxy:target}}}},TCP:{'443':{HTTPS:true}}};
 expect(()=>tailscalePlan(status,serve,443,target,null)).toThrow(/其他服务/);
 const owned={node:'fixture-device',port:443,target};expect(tailscalePlan(status,serve,443,target,owned).owned).toBe(true);
 expect(tailscalePlan(status,serve,443,'http://127.0.0.1:9898',owned)).toMatchObject({owned:true,currentTarget:target,target:'http://127.0.0.1:9898'});
 expect(()=>tailscalePlan(status,{...serve,AllowFunnel:{'fixture.tail.example:443':true}},443,target,owned)).toThrow(/Funnel/);
 expect(()=>tailscalePlan({...status,BackendState:'NeedsLogin'},{},443,target,null)).toThrow(/登录/);
 expect(()=>tailscalePlan(status,serve,443,target,{...owned,node:'source-device'})).toThrow(/其他服务/);
});
