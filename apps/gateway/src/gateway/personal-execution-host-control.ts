import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {HostError} from '@anyvia/contracts/host';
import {composePersonalExecutionHosts} from './personal-execution-hosts.js';

type HostResources=Parameters<typeof composePersonalExecutionHosts>[0];
type Hosts=Awaited<ReturnType<typeof composePersonalExecutionHosts>>;
type PublicIdentity=ReturnType<Hosts['publicIdentity']>;
type CommitListener=(complete:()=>PublicIdentity)=>Promise<PublicIdentity>;
export interface PersonalHostNetwork {bind:string;port:number}
/** Listener lifecycle only. It grants neither a Personal scope nor Native
 * execution. First configuration needs an authenticated product action;
 * restarts may reuse that exact private configuration while every new Host
 * admission continues to require the original recovery and execution policy. */
export class PersonalExecutionHostControl {
  private hosts:Hosts|null=null;private opening:Promise<ReturnType<Hosts['publicIdentity']>>|null=null;private closed=false;private failure:string|null=null;
  constructor(private readonly resources:Omit<HostResources,'network'>){}
  status(){return{state:this.closed?'stopped' as const:this.opening?'starting' as const:this.hosts?'listening' as const:this.failure?'unavailable' as const:'not_configured' as const,identity:this.hosts?.publicIdentity()??null,reason:this.failure};}
  current():Hosts{if(this.closed||!this.hosts)throw new HostError('CAPABILITY_UNVERIFIED');return this.hosts;}
  private assertOpen(){if(this.closed)throw new HostError('AUTH_REVOKED');}
  async start(network:PersonalHostNetwork|undefined,authorize:()=>Promise<void>,commit?:CommitListener){
    network=network?structuredClone(network):undefined;this.assertOpen();
    // Concurrent starts cannot race CA creation or choose another address.
    if(this.opening)throw new HostError('FENCE_STALE');
    if(this.hosts){await authorize();this.assertOpen();if(network){const address=this.hosts.publicIdentity().address;if(!address||address.host!==network.bind||network.port!==0&&address.port!==network.port)throw new HostError('TARGET_CHANGED');}return this.hosts.publicIdentity();}
    const opening=(async()=>{
      let candidate:Hosts|undefined;
      try{
        await authorize();this.assertOpen();
        candidate=await composePersonalExecutionHosts({...this.resources,...(network?{network}:{})});
        // PKI creation is asynchronous. Do not open a listener using the
        // earlier Owner, device, session or recovery observation.
        await authorize();this.assertOpen();
        await candidate.start();await authorize();this.assertOpen();
        const complete=()=>{this.assertOpen();candidate!.commitConfiguration();return candidate!.publicIdentity();};
        const identity=commit?await commit(complete):complete();this.assertOpen();this.hosts=candidate;this.failure=null;return identity;
      }catch(error){await candidate?.stop();this.failure=error instanceof HostError?error.code:'LISTENER_UNAVAILABLE';throw error;}
    })();
    this.opening=opening;try{return await opening;}finally{if(this.opening===opening)this.opening=null;}
  }
  async resumeConfigured(authorize:()=>Promise<void>,commit?:CommitListener){
    if(!existsSync(join(this.resources.home,'host-listener.json')))throw new HostError('CAPABILITY_UNVERIFIED');
    return this.start(undefined,authorize,commit);
  }
  async restore(){
    if(!existsSync(join(this.resources.home,'host-listener.json')))return;
    // Existing configuration only. An unavailable authority leaves the Owner
    // product usable for recovery; it never selects a local substitute.
    try{await this.start(undefined,()=>this.resources.recovery.assertFresh());}catch{ /* state retains the failure for product diagnostics */ }
  }
  async close(){this.closed=true;await this.opening?.catch(()=>{});await this.hosts?.stop();this.hosts=null;}
}
