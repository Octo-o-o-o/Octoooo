import type {PersonalDeviceAccess} from "../adapters/sqlite/personal-device-access.js";
import type {PersonalVault} from "../adapters/sqlite/personal-vault.js";
import type {NativePush} from "../modules/push/application/service.js";
/** Bounded polling only establishes a changed authorized summary, never task completion or delivery. */
export class PersonalDevicePush {
 private timer:ReturnType<typeof setTimeout>|null=null;private stopped=false;private running:Promise<void>|null=null;private cursor='';private seen=new Map<string,string>();private active=new Set<AbortController>();private detach:Array<()=>void>;
 constructor(private access:PersonalDeviceAccess,private vault:PersonalVault,private push:NativePush,private ready:()=>boolean,private deviceAllowed:(deviceId:string)=>boolean){const invalidate=()=>{for(const c of this.active)c.abort();};this.detach=[vault.onLock(invalidate),vault.onAttachmentDeletion(invalidate),access.onInvalidated(invalidate)];}
 start(){if(this.stopped||this.timer||this.running)return;this.timer=setTimeout(()=>{this.timer=null;this.running=this.tick().catch(()=>{}).finally(()=>{this.running=null;this.start();});},2000);this.timer.unref();}
 async tick(){
  if(this.stopped||!this.ready()||this.vault.status().state!=='unlocked')return;
  const page=this.access.pushPage(this.cursor);this.cursor=page.next;
  for(const entry of page.entries){
   if(entry.attention){
    // No registration means no handoff and no consumption: a later successful registration may notify.
    if(!this.deviceAllowed(entry.deviceId)||!this.push.status(entry.deviceId).registered)continue;
    if(!this.access.claimPush(entry.grantId,entry.deviceId,entry.key))continue;
   }else{
    const prior=this.seen.get(entry.grantId);if(prior===entry.key)continue;
    if(!this.seen.has(entry.grantId)&&this.seen.size>=1024)throw Error('Personal notification observation capacity reached');
    this.seen.set(entry.grantId,entry.key);if(prior===undefined||!this.deviceAllowed(entry.deviceId))continue;
   }
   const controller=new AbortController();this.active.add(controller);
   try{await this.push.publishPersonal(entry.deviceId,entry.key,()=>{if(this.stopped||!this.ready()||!this.deviceAllowed(entry.deviceId))throw Error('Personal notification unavailable');this.access.assertPush(entry.grantId,entry.deviceId,entry.key);},controller.signal);if(entry.attention)this.access.finishPush(entry.key,'provider_attempt_finished');}
   catch(error){if(entry.attention)this.access.finishPush(entry.key,'unknown');throw error;}
   finally{this.active.delete(controller);}
   if(this.stopped)return;
  }
 }

 async stop(){this.stopped=true;if(this.timer)clearTimeout(this.timer);this.timer=null;for(const c of this.active)c.abort();for(const detach of this.detach)detach();this.detach=[];await this.running;this.seen.clear();}
}
