import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {HostError,identifier} from '@anyvia/contracts/host';
import type {ExecutionDatabase,TxScope} from '../../modules/execution/ports/database.js';
import type {AuthenticatedSession} from '../../modules/execution/ports/session.js';

export interface ExecutionSessionAuthority {
  begin(tenant:string,device:string,invitation?:string|null):Promise<{url:string;state_cookie:string}>;
  callback(tenant:string,state:string,cookie:string,code:string):Promise<{session:AuthenticatedSession;cookie:string}>;
  authenticate(tenant:string,bearer:string):Promise<AuthenticatedSession>;
  authenticateSetup(tenant:string,bearer:string):Promise<AuthenticatedSession>;
  csrf(session:AuthenticatedSession,value:string,origin:string):void;
  rotate(session:AuthenticatedSession,oldBearer:string):Promise<string>;
  logout(session:AuthenticatedSession):Promise<void>;
}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
/** Both login bindings use the original durable device/session authority. Local
 * passkeys have no OIDC network endpoints, and Owner credentials mint no session. */
export abstract class DurableExecutionSessions implements ExecutionSessionAuthority {
  protected constructor(private readonly sessionStorage:ExecutionDatabase,private readonly origin:string,private readonly sessionTime:()=>number=Date.now){
    const u=new URL(origin);if(u.origin!==origin||u.username||u.password||!(u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='localhost'))throw new HostError('AUTH_REVOKED');
  }
  async begin(tenant:string,device:string,invitation:string|null=null):Promise<{url:string;state_cookie:string}>{void [tenant,device,invitation];throw new HostError('CAPABILITY_UNVERIFIED');}
  async callback(tenant:string,state:string,cookie:string,code:string):Promise<{session:AuthenticatedSession;cookie:string}>{void [tenant,state,cookie,code];throw new HostError('CAPABILITY_UNVERIFIED');}
  private sessionScope(tenant:string,actor:string):TxScope{identifier(tenant);return{tenant,actor,device:null,observedAt:this.sessionTime(),requestId:randomBytes(16).toString('hex'),service:false};}
  private async read(tenant:string,bearer:string,setup:boolean,requireFresh=setup):Promise<AuthenticatedSession>{
    if(!/^[A-Za-z0-9_-]{40,128}$/.test(bearer))throw new HostError('AUTH_REVOKED');
    return this.sessionStorage.transact(this.sessionScope(tenant,'session-auth'),{readOnly:true,reads:[{name:'session',table:'auth_sessions',where:{token_digest:hash(bearer)}},{name:'members',table:'memberships'},{name:'devices',table:'devices'},{name:'tenant',table:'tenants',where:{id:tenant}}],apply:(rows,time)=>{
      const row=rows.get('session')![0],member=rows.get('members')!.find(v=>v.id===row?.user_id),device=rows.get('devices')!.find(v=>v.id===row?.device_id),t=rows.get('tenant')![0],strong=Number(row?.strong_auth_at);
      if(!row||row.state!=='active'||Number(row.expires_at)<=time||member?.status!=='active'||!device||device.revoked_at!==null||device.user_id!==member.id||device.credential_generation!==row.device_generation||t?.status!=='active'||!setup&&t.quarantined!==false||!Number.isSafeInteger(strong)||strong<0||strong>time||requireFresh&&strong+300000<=time)throw new HostError('AUTH_REVOKED');
      return{result:{tenant,actor:String(row.user_id),device:String(row.device_id),csrf:String(row.csrf),strongAuthAt:strong,sessionId:row.id,sessionGeneration:String(row.refresh_generation)},writes:[]};
    }});
  }
  authenticate(tenant:string,bearer:string){return this.read(tenant,bearer,false);}
  /** Setup-only fresh UV while business restore is quarantined. Never use this
   * to admit work, grant scope, or link an execution actor. */
  authenticateSetup(tenant:string,bearer:string){return this.read(tenant,bearer,true);}
  authenticateLogout(tenant:string,bearer:string){return this.read(tenant,bearer,true,false);}
  async rotate(session:AuthenticatedSession,oldBearer:string):Promise<string>{
    const replacement=randomBytes(32).toString('base64url');return this.sessionStorage.transact(this.sessionScope(session.tenant,session.actor),{reads:[{name:'session',table:'auth_sessions',where:{id:session.sessionId}}],apply:(rows,time)=>{const row=rows.get('session')![0];if(!row||row.state!=='active'||row.token_digest!==hash(oldBearer)||Number(row.expires_at)<=time||row.user_id!==session.actor||row.device_id!==session.device||String(row.refresh_generation)!==session.sessionGeneration)throw new HostError('AUTH_REVOKED');return{result:replacement,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),token_digest:hash(replacement),refresh_generation:String(BigInt(String(row.refresh_generation))+1n),expires_at:time+900000}}]};}});
  }
  async logout(session:AuthenticatedSession):Promise<void>{await this.sessionStorage.transact(this.sessionScope(session.tenant,session.actor),{reads:[{name:'session',table:'auth_sessions',where:{id:session.sessionId}}],apply:rows=>{const row=rows.get('session')![0];if(!row||row.user_id!==session.actor||row.device_id!==session.device)throw new HostError('AUTH_REVOKED');return{result:undefined,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),state:'revoked'}}]};}});}
  csrf(session:AuthenticatedSession,value:string,origin:string):void{if(origin!==this.origin||value.length!==session.csrf.length||!timingSafeEqual(Buffer.from(value),Buffer.from(session.csrf)))throw new HostError('AUTH_REVOKED');}
}
