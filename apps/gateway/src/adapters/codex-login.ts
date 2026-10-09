import {ClientError} from "../client-error.js";
import {validateCodexLifecycleResponse} from "./codex-lifecycle-validation.js";
export interface CodexPairingPrompt {loginId:string;verificationUrl:string;userCode:string;storage:"ephemeral";expiresAt:number}
/** Transient official login ceremony. No credential copying, logging or persistent browser code. */
export class CodexLogin {
 private state:"idle"|"starting"|"pending"|"succeeded"|"failed"|"cancelled"="idle";private id:string|null=null;private deadline=0;
 private early:Array<{loginId?:string|null;success:boolean}>=[];
 constructor(private now:()=>number=Date.now){}
 start(){if(!['idle','failed','cancelled'].includes(this.state))throw new ClientError("已有官方配对正在进行",409);this.state='starting';this.id=null;this.early=[];this.deadline=this.now()+10*60*1000;}
 accept(value:unknown):CodexPairingPrompt{if(this.state!=='starting'||this.now()>=this.deadline)throw new ClientError("官方配对已失效",409);validateCodexLifecycleResponse('account/login/start',value);const v=value as {type:string;loginId:string;verificationUrl:string;userCode:string};if(v.type!=='chatgptDeviceCode'||!v.loginId||v.loginId.length>256||!v.userCode||v.userCode.length>128)throw new ClientError("官方配对回应类型无效",422);const url=new URL(v.verificationUrl);if(url.protocol!=='https:'||url.hostname!=='auth.openai.com'||url.username||url.password||url.hash)throw new ClientError("官方配对地址不符合固定来源",422);this.id=v.loginId;this.state='pending';for(const notice of this.early)this.apply(notice);this.early=[];return {loginId:v.loginId,verificationUrl:url.href,userCode:v.userCode,storage:'ephemeral',expiresAt:this.deadline};}
 receive(value:unknown){validateCodexLifecycleResponse('account/login/completed',value);const notice=value as {loginId?:string|null;success:boolean};if(this.state==='starting'){if(this.early.length>=4)throw new ClientError("官方配对通知超出边界",429);this.early.push({loginId:notice.loginId??null,success:notice.success});}else this.apply(notice);}
 private apply(notice:{loginId?:string|null;success:boolean}){if(this.state==='pending'&&this.now()<this.deadline&&notice.loginId===this.id)this.state=notice.success?'succeeded':'failed';}
 inspect(id:string){if(id!==this.id)throw new ClientError("官方配对标识不匹配",409);if(this.now()>=this.deadline&&['pending','starting'].includes(this.state))this.state='cancelled';return {state:this.state,expiresAt:this.deadline,storage:'ephemeral' as const};}
 authenticated(){return this.state==='succeeded';}
 cancel(){this.state='cancelled';this.early=[];return this.id;}
}
