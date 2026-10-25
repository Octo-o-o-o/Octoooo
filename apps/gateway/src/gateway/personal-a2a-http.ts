import {A2ADpopNonceRequired} from '../adapters/host-transport/integration-a2a-dpop.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HostError, parseHostBytes } from '@anyvia/contracts/host';
import { INTEGRATION_CONTRACT_VERSION, INTEGRATION_EXTENSIONS } from '@anyvia/contracts/integration';
import { integrationDigest } from '@anyvia/contracts/integration-digest';
import { A2AError, type IntegrationA2A } from '../modules/personal/application/integration-a2a.js';
import type { A2AMessage, A2AState, IntegrationA2APrincipal } from '../modules/personal/ports/integration-a2a.js';

export interface PersonalA2AConfiguration { endpoint: string; allowedOrigins?: string[]; maximumWaitMs?: number }
export interface A2AHttpAuthority { authenticate(request: IncomingMessage): Promise<IntegrationA2APrincipal>; assertCurrent(principal: IntegrationA2APrincipal): Promise<void> }
type RpcId = string | number | null;
const object = (v: unknown, keys: string[]) => { if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !keys.includes(k))) throw new A2AError(-32602, 'Invalid parameters'); return v as Record<string, unknown>; };
const string = (v: unknown) => { if (typeof v !== 'string' || !v || v.length > 4096) throw new A2AError(-32602, 'Invalid identifier'); return v; };
const integer = (v: unknown, min: number, max: number) => { if (!Number.isSafeInteger(v) || Number(v) < min || Number(v) > max) throw new A2AError(-32602, 'Invalid integer'); return Number(v); };

/** A2A 1.0 JSON-RPC HTTP binding. Host sockets never impersonate this endpoint. */
export class PersonalA2AHttp {
  private readonly endpoint: URL;
  private readonly origins: Set<string>;
  private readonly inflight = new Set<AbortController>();
  private readonly active = new Map<string, number>();
  private readonly rates = new Map<string, { until: number; count: number }>();
  private disposed = false;
  constructor(private readonly service: IntegrationA2A, private readonly authority: A2AHttpAuthority, private readonly config: PersonalA2AConfiguration) {
    this.endpoint = new URL(config.endpoint); this.origins = new Set(config.allowedOrigins ?? []);
    if (this.endpoint.username || this.endpoint.password || this.endpoint.search || this.endpoint.hash || !['https:', 'http:'].includes(this.endpoint.protocol) || this.endpoint.protocol === 'http:' && !['localhost','127.0.0.1','[::1]'].includes(this.endpoint.hostname) || this.origins.size > 32 || [...this.origins].some(v => new URL(v).origin !== v) || config.maximumWaitMs !== undefined && (!Number.isSafeInteger(config.maximumWaitMs) || config.maximumWaitMs < 1000 || config.maximumWaitMs > 55000)) throw new HostError('INVALID_REQUEST');
  }
  dispose() { this.disposed = true; for (const controller of this.inflight) controller.abort(); this.rates.clear(); }
  card(p?: IntegrationA2APrincipal): Record<string, unknown> {
    const manifest = p?.manifest;
    return { name: 'Anyvia', description: 'Authorized task and Memory access through the original Anyvia command service', version: INTEGRATION_CONTRACT_VERSION,
      supportedInterfaces: [{ url: this.endpoint.href, protocolBinding: 'JSONRPC', protocolVersion: '1.0', ...(p ? { tenant: p.actor.scope.tenant } : {}) }],
      capabilities: { streaming: true, pushNotifications: false, extendedAgentCard: true, extensions: Object.entries(INTEGRATION_EXTENSIONS).filter(([,uri]) => !manifest || manifest.extensionUris.includes(uri)).map(([name,uri]) => ({ uri, description: name, required: false, params: { contractVersion: INTEGRATION_CONTRACT_VERSION, ...(manifest ? { schemaDigest: manifest.schemaDigest, operations: p!.operations.filter(op => op.startsWith(name === 'schedules' ? 'schedule.' : name === 'memory-provenance' ? 'memory.' : name === 'event-recovery' ? 'replication.' : '')) } : {}), schema: 'https://anyvia.octoooo.com/spec/integration/1.1/command', negotiation: 'required for matching advanced operations' } })) },
      securitySchemes: { scoped: { httpAuthSecurityScheme: { scheme: 'DPoP', description: 'Owner-issued scoped credential bound to an ES256 client key; original Personal and Native permissions are still required' } } },
      securityRequirements: [{ schemes: { scoped: { list: [] } } }], defaultInputModes: ['text/plain','application/json'], defaultOutputModes: ['application/json'],
      skills: p ? p.operations.filter(op => manifest!.capabilities.execute.includes(op) || manifest!.capabilities.observe.includes(op)).map(op => ({ id: op, name: op, description: 'Subject to the original current authorization and negotiated integration schemas', tags: ['authorized-integration'], examples: [], inputModes: ['application/json'], outputModes: ['application/json'] })) : [], signatures: [] };
  }
  async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', this.endpoint.origin), card = url.pathname === '/.well-known/agent-card.json';
    if (!card && url.pathname !== this.endpoint.pathname) return false;
    let id: RpcId = null, principal: IntegrationA2APrincipal | undefined, activeKey: string | undefined;
    const controller = new AbortController(), abort = () => controller.abort();
    res.setHeader('cache-control','no-store'); res.setHeader('x-content-type-options','nosniff'); res.setHeader('referrer-policy','no-referrer'); res.setHeader('A2A-Version','1.0');
    const reply = (status: number, body: unknown) => { if (res.destroyed) return; if (!res.headersSent) { res.statusCode = status; res.setHeader('content-type','application/json'); } res.end(JSON.stringify(body)); };
    try {
      const counts = new Map<string, number>(); for (let i=0;i<req.rawHeaders.length;i+=2) { const key=req.rawHeaders[i]!.toLowerCase(); counts.set(key,(counts.get(key)??0)+1); }
      if (['host','authorization','dpop','origin','a2a-version','a2a-extensions','content-type'].some(k => (counts.get(k)??0)>1) || req.headers.host !== this.endpoint.host || url.origin !== this.endpoint.origin || url.search) { reply(400,{ error:'invalid_resource' }); return true; }
      const origin = req.headers.origin;
      if (origin && !this.origins.has(origin)) { reply(403,{ error:'invalid_origin' }); return true; }
      if (origin) { res.setHeader('access-control-allow-origin',origin); res.setHeader('vary','Origin'); res.setHeader('access-control-expose-headers','A2A-Version, A2A-Extensions, WWW-Authenticate, DPoP-Nonce'); }
      if (req.method === 'OPTIONS' && origin) { res.setHeader('access-control-allow-methods','GET, POST, OPTIONS'); res.setHeader('access-control-allow-headers','Authorization, DPoP, Content-Type, A2A-Version, A2A-Extensions'); res.statusCode=204;res.end();return true; }
      if (this.disposed) { reply(503,{ error:'a2a_unavailable' }); return true; }
      const now=Date.now(), ip=req.socket.remoteAddress??'unknown'; for(const [key,v]of this.rates)if(v.until<=now)this.rates.delete(key);
      const rate=this.rates.get(ip)??{until:now+60000,count:0};if(!this.rates.has(ip)&&this.rates.size>=256||++rate.count>240){reply(429,{error:'rate_limited'});return true;}this.rates.set(ip,rate);
      if (req.headers['a2a-version'] !== undefined && req.headers['a2a-version'] !== '1.0') throw new A2AError(-32009,'A2A version not supported');
      if (card && req.method === 'GET') {
        if(req.headers.authorization||req.headers.dpop)principal=await this.authority.authenticate(req);
        if(principal)await this.authority.assertCurrent(principal);
        reply(200,this.card(principal));return true;
      }
      if (req.method !== 'POST') { res.setHeader('allow','POST, OPTIONS');reply(405,{error:'method_not_allowed'});return true; }
      if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type']??'')) { reply(415,{error:'json_required'});return true; }
      principal=await this.authority.authenticate(req);
      const candidateKey=integrationDigest([principal.actor.scope.tenant,principal.actor.scope.actor,principal.actor.scope.device]);
      if(this.inflight.size>=32||(this.active.get(candidateKey)??0)>=4){reply(429,{error:'concurrency_limited'});return true;}
      activeKey=candidateKey;
      this.inflight.add(controller);this.active.set(activeKey,(this.active.get(activeKey)??0)+1);res.once('close',abort);
      const body=object(await this.read(req,controller.signal),['jsonrpc','id','method','params']);
      if(body.jsonrpc!=='2.0'||typeof body.method!=='string'||!Object.hasOwn(body,'id')||!(typeof body.id==='string'&&body.id.length<=128||typeof body.id==='number'&&Number.isSafeInteger(body.id)))throw new A2AError(-32600,'JSON-RPC request with id required');
      id=body.id as RpcId;
      const params=(body.params??{}) as Record<string,unknown>;
      if(params.tenant!==undefined&&params.tenant!==''&&params.tenant!==principal.actor.scope.tenant)throw new HostError('TENANT_MISMATCH');
      const extensions=new Set(String(req.headers['a2a-extensions']??'').split(',').map(v=>v.trim()).filter(Boolean));
      if(extensions.size>16)throw new A2AError(-32602,'Too many extensions');
      res.setHeader('A2A-Extensions',[...extensions].filter(v=>principal!.manifest.extensionUris.includes(v)).join(', '));
      const taskParams=()=>{const p=object(params,['tenant','id','historyLength']);return{id:string(p.id),historyLength:p.historyLength===undefined?undefined:integer(p.historyLength,0,1000)};};
      let result:unknown;
      switch(body.method){
        case 'GetExtendedAgentCard': object(params,['tenant']);result=this.card(principal);break;
        case 'SendMessage': case 'SendStreamingMessage': {
          const p=object(params,['tenant','message','configuration','metadata']);
          const message=object(p.message,['messageId','contextId','taskId','role','parts','metadata','extensions','referenceTaskIds']) as unknown as A2AMessage;
          const configuration=object(p.configuration??{},['acceptedOutputModes','taskPushNotificationConfig','historyLength','returnImmediately']);
          if(configuration.taskPushNotificationConfig)throw new A2AError(-32003,'Push notifications are not supported');
          if(configuration.returnImmediately!==undefined&&typeof configuration.returnImmediately!=='boolean')throw new A2AError(-32602,'Invalid returnImmediately');
          if(configuration.acceptedOutputModes!==undefined&&(!Array.isArray(configuration.acceptedOutputModes)||configuration.acceptedOutputModes.some(v=>typeof v!=='string')||configuration.acceptedOutputModes.length&&!configuration.acceptedOutputModes.some(v=>['application/json','text/plain'].includes(v))))throw new A2AError(-32005,'Output media type not supported');
          const metadata=object(p.metadata??{},Object.values(INTEGRATION_EXTENSIONS));
          const extension=metadata[INTEGRATION_EXTENSIONS['execution-control']]??metadata[INTEGRATION_EXTENSIONS.schedules]??metadata[INTEGRATION_EXTENSIONS['memory-provenance']];
          const task=await this.service.send(principal,message,extension,extensions);
          if(body.method==='SendStreamingMessage'){await this.stream(res,id,this.service.subscribe(principal,task.id,controller.signal,true),controller.signal,principal);return true;}
          const history=configuration.historyLength===undefined?undefined:integer(configuration.historyLength,0,1000);
          const resolved=configuration.returnImmediately===true?task:await this.service.wait(principal,task.id,controller.signal,this.config.maximumWaitMs??25000);
          result={task:history===undefined?resolved:await this.service.get(principal,task.id,history)};break;
        }
        case 'GetTask': {const p=taskParams();result=await this.service.get(principal,p.id,p.historyLength);break;}
        case 'ListTasks': {
          const p=object(params,['tenant','contextId','status','pageSize','pageToken','historyLength','statusTimestampAfter','includeArtifacts']);
          if(p.status!==undefined&&!['TASK_STATE_UNSPECIFIED','TASK_STATE_SUBMITTED','TASK_STATE_WORKING','TASK_STATE_COMPLETED','TASK_STATE_FAILED','TASK_STATE_CANCELED','TASK_STATE_INPUT_REQUIRED','TASK_STATE_REJECTED','TASK_STATE_AUTH_REQUIRED'].includes(String(p.status))||p.includeArtifacts!==undefined&&typeof p.includeArtifacts!=='boolean')throw new A2AError(-32602,'Invalid task filter');
          result=await this.service.list(principal,{contextId:p.contextId?string(p.contextId):undefined,status:p.status&&p.status!=='TASK_STATE_UNSPECIFIED'?p.status as A2AState:undefined,pageSize:p.pageSize===undefined?undefined:integer(p.pageSize,1,100),pageToken:p.pageToken?string(p.pageToken):undefined,historyLength:p.historyLength===undefined?undefined:integer(p.historyLength,0,1000),statusTimestampAfter:p.statusTimestampAfter?string(p.statusTimestampAfter):undefined,includeArtifacts:p.includeArtifacts as boolean|undefined});break;
        }
        case 'CancelTask': {
          const p=object(params,['tenant','id','metadata']), metadata=object(p.metadata??{},[INTEGRATION_EXTENSIONS['durable-control']]);
          const durable=object(metadata[INTEGRATION_EXTENSIONS['durable-control']],['operationId']);
          result=await this.service.cancel(principal,string(p.id),string(durable.operationId),extensions);break;
        }
        case 'SubscribeToTask': {
          const p=object(params,['tenant','id']);const stream=this.service.subscribe(principal,string(p.id),controller.signal);
          await this.stream(res,id,stream,controller.signal,principal);return true;
        }
        case 'CreateTaskPushNotificationConfig':case 'GetTaskPushNotificationConfig':case 'ListTaskPushNotificationConfigs':case 'DeleteTaskPushNotificationConfig':throw new A2AError(-32003,'Push notifications are not supported');
        default:throw new A2AError(-32601,'Method not found');
      }
      await this.authority.assertCurrent(principal);reply(200,{jsonrpc:'2.0',id,result});return true;
    }catch(error){
      // Resource-server nonce challenge (RFC 9449 sections 7.1 and 9).
      // The Original nonce transaction has already committed before this error.
      if(error instanceof A2ADpopNonceRequired){
        if(res.headersSent){res.destroy();return true;}
        res.setHeader('www-authenticate','DPoP error="use_dpop_nonce", algs="ES256"');
        res.setHeader('dpop-nonce',error.nonce);reply(401,{error:'use_dpop_nonce'});return true;
      }
      const auth=error instanceof HostError&&['AUTH_REVOKED','TENANT_MISMATCH'].includes(error.code);
      const rpc=error instanceof A2AError?error:new A2AError(error instanceof HostError?-32000:-32603,error instanceof HostError?error.code:'Internal error');
      if(auth&&!res.headersSent)res.setHeader('www-authenticate',req.headers.authorization?'DPoP error="invalid_token", algs="ES256"':'DPoP algs="ES256"');
      if(res.headersSent){if(!res.destroyed)res.end('data: '+JSON.stringify({jsonrpc:'2.0',id,error:{code:rpc.code,message:rpc.message,...(rpc.data?{data:rpc.data}:{})}})+'\n\n');}
      else reply(auth?401:200,{jsonrpc:'2.0',id,error:{code:rpc.code,message:rpc.message,...(rpc.data?{data:rpc.data}:{})}});
      return true;
    }finally{res.off('close',abort);controller.abort();this.inflight.delete(controller);if(activeKey){const n=(this.active.get(activeKey)??1)-1;if(n)this.active.set(activeKey,n);else this.active.delete(activeKey);}}
  }
  private async stream(res:ServerResponse,id:RpcId,events:AsyncGenerator<Record<string,unknown>>,signal:AbortSignal,principal:IntegrationA2APrincipal){
    // Pull once before headers so a terminal subscription returns a normal RPC error.
    let next=await events.next();
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','connection':'keep-alive','x-accel-buffering':'no'});
    try{while(!next.done&&!signal.aborted&&!res.destroyed){await this.authority.assertCurrent(principal);if(!res.write('data: '+JSON.stringify({jsonrpc:'2.0',id,result:next.value})+'\n\n'))await new Promise<void>(resolve=>{const done=()=>{res.off('drain',done);res.off('close',done);resolve();};res.once('drain',done);res.once('close',done);});next=await events.next();}if(!res.destroyed)res.end();}finally{await events.return(undefined);}
  }
  private read(req:IncomingMessage,signal:AbortSignal):Promise<unknown>{
    return new Promise((resolve,reject)=>{const parts:Buffer[]=[];let bytes=0,finished=false;const end=(error?:Error)=>{if(finished)return;finished=true;clearTimeout(timer);req.off('data',data);req.off('end',complete);req.off('error',end);signal.removeEventListener('abort',abort);if(error){req.pause();reject(error);}else{try{resolve(parseHostBytes(Buffer.concat(parts,bytes)));}catch{reject(new A2AError(-32700,'Parse error'));}}};const data=(part:Buffer)=>{bytes+=part.length;if(bytes>1048576)end(new A2AError(-32600,'Request too large'));else parts.push(part);};const complete=()=>end(),abort=()=>end(new A2AError(-32000,'Request disconnected'));const timer=setTimeout(()=>end(new A2AError(-32600,'Request timeout')),15000);req.on('data',data);req.once('end',complete);req.once('error',end);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
  }
}
