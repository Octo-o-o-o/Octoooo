// Isolated UI transport fixture; product Device and playback lifecycle remain real.
export { ClientFailure } from "../../packages/client/src/client.js";
export const createRequestId = () => crypto.randomUUID();
const listeners = new Set<(value:unknown)=>void>();
const state={plays:0,pauses:0,cancelled:0,creates:0,hold:false,release:null as null|(()=>void),emit:(value:unknown)=>{for(const listener of listeners)listener(value);},subscribers:()=>listeners.size};
Object.assign(window,{presentationFixture:state});
export class DeviceClient {
  cache={list:()=>[]};
  bind(){} onInvalidated(){return ()=>{};} async sync(){}
  async catalog(){return {projects:[],sessions:[],protocol:"anyvia-agent-input/1"};}
  async request(){return {};}
  url(path:string){return new URL(path,location.href).href;}
}
export class DeviceSession {
  constructor(private options:{changed:(state:unknown)=>void;synchronized:()=>void}){}
  start(){this.options.changed({state:"ready",scopes:["activity:view","reply:create"],message:"TTS 已开启 · 测试传输"});this.options.synchronized();}
  stop(){} async refresh(){}
  onPresentation(listener:(value:unknown)=>void){listeners.add(listener);return ()=>listeners.delete(listener);}
}
export class PresentationClient {
  constructor(public device:DeviceClient){}
  async bootstrap(){return {generation:1,avatar:{effective_enabled:false},tts:{desired_enabled:true,effective_enabled:true,configured:true,reason:"ready"},preferences_writable:false};}
  async jobs(){return [];}
  async create(){state.creates++;if(state.hold)await new Promise<void>(resolve=>{state.release=resolve;});return {id:crypto.randomUUID(),state:"ready"};}
  async job(id:string){return {id,state:"ready"};}
  async audio(){return new Blob(['fixture-audio'],{type:'audio/wav'});}
  async start(){return {may_play:true,fence_id:'fixture-fence',expires_at:Date.now()+5000};}
  async renew(){return {fence_id:'fixture-fence',expires_at:Date.now()+5000};}
  async playback(){} async cancel(){state.cancelled++;}
}
window.Audio=class {
  onended:null|(()=>void)=null;onerror:null|(()=>void)=null;paused=true;
  async play(){this.paused=false;state.plays++;}
  pause(){this.paused=true;state.pauses++;}
  removeAttribute(){}load(){}
} as unknown as typeof Audio;
