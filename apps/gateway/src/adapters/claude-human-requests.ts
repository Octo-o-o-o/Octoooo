import type {NativeHumanChannel,NativeHumanRef,NativeHumanRequest,NativeHumanSnapshot} from '@anyvia/connector-api';
import type {PermissionResult} from '@anthropic-ai/claude-agent-sdk';
import type {ClaudeSdkTransport,ClaudeNativePermission,ClaudeFinalWrite} from './claude-sdk-transport.js';
export class ClaudeHumanRequests implements NativeHumanChannel {
 readonly protocol='claude-agent-sdk' as const;
 constructor(private readonly transport:ClaudeSdkTransport){}
 private request(p:ClaudeNativePermission):NativeHumanRequest{return {ref:structuredClone(p.ref),method:'can_use_tool',params:structuredClone(p.sourceContext),item:null,contextComplete:true,state:p.state,outcome:'unknown',sequence:p.sequence,observedAt:p.observedAt};}
 snapshot():NativeHumanSnapshot{const requests=this.transport.snapshot().map(p=>this.request(p));return {instanceEpoch:this.transport.instanceEpoch,sequence:Math.max(0,...requests.map(p=>p.sequence)),coverage:'connection_only',requests};}
 subscribe(listener:(request:NativeHumanRequest)=>void){return this.transport.subscribe(p=>listener(this.request(p)));}
 validateResponse(ref:NativeHumanRef,result:unknown):unknown{if(ref.protocol!=='claude-agent-sdk')throw Error('Native response protocol mismatch');return this.transport.validateResponse(ref,result as PermissionResult);}
 async respond(ref:NativeHumanRef,result:unknown,guard?:ClaudeFinalWrite):Promise<{state:'sent';execution:'unknown'}>{const response=this.validateResponse(ref,result);if(ref.protocol!=='claude-agent-sdk'||!guard)throw Error('Native response final authority missing');return this.transport.respond(ref,response as PermissionResult,guard);}
}
