import type {IntegrationStrongRelay} from './integration-strong-relay.js';
import { request, Agent } from 'node:https';
import {randomUUID} from 'node:crypto';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { HostError, canonicalHost } from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import type { IntegrationOperationHandle } from '@anyvia/connector-api/integration';
import type { IntegrationHostSupervisor } from './integration-supervisor.js';
import type { HostTransportConfiguration } from './transport.js';
import {TLSSocket} from 'node:tls';
import type {IntegrationSourceRelay} from './integration-source-relay.js';
interface HostOffer { effectId: string; signedTicket: string; command: unknown }
/** Internal outbound Host2 transport sharing the original node mTLS identity. */
export class IntegrationHostTransport {
  private active = false;
  private live: Promise<void> | null = null;
  private sourceLive:Promise<void>|null=null;
  private strongLive:Promise<void>|null=null;
  private abort = new AbortController();
  private readonly agent: Agent | HttpsProxyAgent<string>;
  private readonly streamId=randomUUID();private negotiatedEpoch:string|null=null;
  constructor(private readonly config: HostTransportConfiguration, private readonly supervisor: IntegrationHostSupervisor, private readonly epoch: () => string,private readonly schemaDigest:string,private readonly source?:IntegrationSourceRelay,private readonly strong?:IntegrationStrongRelay) {
    const url = new URL(config.gateway);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.username || url.password || url.search || url.hash) throw new HostError('AUTH_REVOKED');
    this.agent = config.proxy ? new HttpsProxyAgent(config.proxy) : new Agent({ keepAlive: true, maxSockets: 2, minVersion: 'TLSv1.3', ca: config.ca, cert: config.cert, key: config.key });
  }
  private http(path: string, input?: unknown,finalCheck?:()=>void): Promise<unknown> {
    const bytes = input === undefined ? null : Buffer.from(canonicalHost(input));
    if (bytes && bytes.length > 1048576) throw new HostError('CAPACITY_EXHAUSTED');
    return new Promise((resolve, reject) => {
      const req = request(new URL(path, this.config.gateway), { agent: this.agent, ca: this.config.ca, cert: this.config.cert, key: this.config.key, rejectUnauthorized: true, minVersion: 'TLSv1.3', signal: this.abort.signal, method: bytes ? 'POST' : 'GET', timeout: 10000, headers: { 'x-anyvia-tenant': this.config.hello.tenant_id, 'x-anyvia-node': this.config.hello.node_id, 'x-anyvia-epoch': this.epoch(), ...(bytes ? { 'content-type': 'application/json', 'content-length': bytes.length } : {}) } }, response => {
        const parts: Buffer[] = []; let size = 0;
        response.on('data', (b: Buffer) => { if ((size += b.length) > 4194304) response.destroy(new HostError('CAPACITY_EXHAUSTED')); else parts.push(b); });
        response.once('error', reject); response.once('end', () => { try { if (response.statusCode !== 200) throw new HostError('NODE_UNAVAILABLE'); resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (error) { reject(error); } });
      });
      req.once('error', reject); req.once('timeout', () => req.destroy(new HostError('NODE_UNAVAILABLE')));
      if(!finalCheck)req.end(bytes);
      else req.once('socket',socket=>{
        const write=()=>{try{
          if(!(socket instanceof TLSSocket)||!socket.authorized||Object.prototype.toString.call(finalCheck)==='[object AsyncFunction]')throw new HostError('AUTH_REVOKED');
          const outcome:unknown=finalCheck();if(outcome!==undefined){if(outcome instanceof Promise)void outcome.catch(()=>{});throw new HostError('AUTH_REVOKED');}
          req.end(bytes);
        }catch(error){req.destroy(error instanceof Error?error:new HostError('AUTH_REVOKED'));}};
        if(socket instanceof TLSSocket&&socket.authorized&&!socket.connecting)write();else socket.once('secureConnect',write);
      });
    });
  }
  async flush(): Promise<void> {
    await this.flushRows(this.supervisor.journal.pending());
  }
  /** A one-shot recovery never publishes another operation's pending rows. */
  async flushEffect(effectId:string,finalCheck:()=>void):Promise<number>{
    this.checkRecovery(finalCheck);return this.flushRows(this.supervisor.journal.pending(effectId),finalCheck);
  }
  private checkRecovery(check:()=>void){if(check.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');const result:unknown=check();if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}
  private async flushRows(rows:ReturnType<IntegrationHostSupervisor['journal']['pending']>,finalCheck?:()=>void):Promise<number>{
    let acknowledged=0;
    for (const row of rows) {
      if(finalCheck)this.checkRecovery(finalCheck);
      const ack = await this.http('/v1/execution/host/integration/receipt', { effectId: row.effectId, receipt: row.receipt },finalCheck) as { durable?: boolean };
      if (ack.durable !== true) throw new HostError('DELIVERY_UNKNOWN');
      if(finalCheck)this.checkRecovery(finalCheck);this.supervisor.journal.acknowledge(row.position);acknowledged++;
    }
    return acknowledged;
  }
  async cycle(): Promise<void> {
    await this.flush();
    const queries = await this.http('/v1/execution/host/integration/queries') as Array<{ effectId: string; handle: IntegrationOperationHandle }>;
    if (!Array.isArray(queries) || queries.length > 128) throw new HostError('INVALID_REQUEST');
    for (const query of queries) { try { await this.supervisor.reconcileHandle(query.effectId, query.handle); } catch { /* A query never creates execution; original operation remains unresolved. */ } }
    await this.flush(); if (this.epoch() === '0') return;
    const epoch=this.epoch();if(this.negotiatedEpoch!==epoch){
      const hello=this.config.hello,value=await this.http('/v1/execution/host/integration/hello',{protocol:'anyvia.host/2',encoding:'anyvia-json/1',connectionEpoch:epoch,stream:{id:this.streamId,epoch,sequence:'0'},effectId:'hello:'+hello.node_id,ticket:null,kind:'hello',body:{tenantId:hello.tenant_id,hostId:hello.node_id,bootId:hello.boot_id,contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:this.schemaDigest,manifestDigest:hello.manifest_digest,protocols:['anyvia.host/1','anyvia.host/2']}}) as {protocol?:string;encoding?:string;connectionEpoch?:string;streamId?:string;bootId?:string;contractVersion?:string};
      if(value.protocol!=='anyvia.host/2'||value.encoding!=='anyvia-json/1'||value.connectionEpoch!==epoch||value.streamId!==this.streamId||value.bootId!==hello.boot_id||value.contractVersion!==INTEGRATION_CONTRACT_VERSION||this.epoch()!==epoch)throw new HostError('PROTOCOL_INCOMPATIBLE');this.negotiatedEpoch=epoch;
    }
    const offers = await this.http('/v1/execution/host/integration/offers') as HostOffer[];
    if (!Array.isArray(offers) || offers.length > 1) throw new HostError('INVALID_REQUEST');
    for (const offer of offers) await this.supervisor.execute(offer.effectId, offer.signedTicket, offer.command);
    await this.flush();
  }
  start(): void {
    if (this.active) return; this.active = true; this.abort = new AbortController();
    this.live = (async () => { let delay = 250; while (this.active) {
      try { await this.cycle(); delay = 250; } catch { delay = Math.min(delay * 2, 5000); }
      if (this.active) await new Promise<void>(resolve => { const done = () => { clearTimeout(timer); this.abort.signal.removeEventListener('abort', done); resolve(); }; const timer = setTimeout(done, delay); this.abort.signal.addEventListener('abort', done, { once: true }); });
    } })();
    if(this.source)this.sourceLive=(async()=>{let delay=250;while(this.active){
      try{
        const epoch=this.epoch(),assertTransport=()=>{if(!this.active||epoch==='0'||this.epoch()!==epoch||this.negotiatedEpoch!==epoch)throw new HostError('FENCE_STALE');};assertTransport();
        await this.source!.cycle((request,check)=>this.http('/v1/execution/host/integration/memory-source',request,check),assertTransport);delay=250;
      }catch{delay=Math.min(delay*2,5000);}
      if(this.active)await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);this.abort.signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,delay);this.abort.signal.addEventListener('abort',done,{once:true});});
    }})();
    if(this.strong)this.strongLive=(async()=>{let delay=250;while(this.active){
      try{
        const epoch=this.epoch(),assertTransport=()=>{if(!this.active||epoch==='0'||this.epoch()!==epoch||this.negotiatedEpoch!==epoch)throw new HostError('FENCE_STALE');};assertTransport();
        await this.strong!.cycle((request,check)=>this.http('/v1/execution/host/integration/strong-authentication',request,check),assertTransport);delay=250;
      }catch{delay=Math.min(delay*2,5000);}
      if(this.active)await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);this.abort.signal.removeEventListener('abort',done);resolve();},timer=setTimeout(done,delay);this.abort.signal.addEventListener('abort',done,{once:true});});
    }})();
  }
  async stop(): Promise<void> { this.active = false; this.abort.abort(); await Promise.all([this.live,this.sourceLive,this.strongLive]); this.agent.destroy(); }
}
