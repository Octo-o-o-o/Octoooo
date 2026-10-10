import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {test,expect} from 'vitest';
import {OpenCodeInvocationRuntimeAdapter} from '../apps/gateway/src/adapters/opencode-invocation-runtime.js';
import {OpenCodeOwnedHttp} from '../apps/gateway/src/adapters/opencode-owned-http.js';
import type {OpenCodeExecutionBinding} from '../apps/gateway/src/modules/shared/opencode-invocation-types.js';
test('independent OpenCode stopped old instance cannot permanently block a new owned instance',async()=>{
 let requests=0;const server=createServer(async(req,res)=>{for await(const chunk of req)void chunk;requests++;res.destroy();});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const addr=server.address();if(!addr||typeof addr==='string')throw Error('fixture');
 let alive=true;const http=new OpenCodeOwnedHttp({port:addr.port,authorization:()=> 'Basic '+Buffer.from('public:software-fixture').toString('base64'),assertCurrent(){if(!alive)throw Error('stopped');}});
 const old:OpenCodeExecutionBinding={protocol:'opencode-server',connectionId:'public-connection',connectionRevision:1,connectionEpoch:1,hostId:'public-host',instanceEpoch:'old',profileDigest:'public-software-only',policy:{evidenceId:'software-only-no-OS-claim',expiresAt:Date.now()+30000,readOnly:true,networkDisabled:true,builtInToolsDisabled:true}};
 let current=old;const runtime=new OpenCodeInvocationRuntimeAdapter({binding:()=>current,acquire:()=>({http,workspace:'/public-empty-fixture',assertCurrent(){if(!alive)throw Error('stopped');},stop(){alive=false;}})},()=>{});
 const payload=(id:string)=>({operation:'opencode_prompt_v1' as const,prompt:'Public software protocol fixture',maxRequests:1 as const,requestedSessionId:'ses_'+id.replaceAll('-',''),requestedMessageId:'msg_'+id.replaceAll('-','')});
 try{const first=randomUUID();runtime.begin(old,first,payload(first),write=>write());await expect.poll(()=>requests).toBe(1);runtime.stopConnection(old.connectionId);alive=true;current={...old,instanceEpoch:'new',connectionRevision:2,connectionEpoch:2};const next=randomUUID();expect(()=>runtime.begin(current,next,payload(next),write=>write())).not.toThrow();await expect.poll(()=>requests).toBe(2);
 }finally{runtime.dispose();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
