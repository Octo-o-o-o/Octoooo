import {randomUUID} from "node:crypto";
import {expect,it,vi} from "vitest";
import {VoiceService} from "../apps/gateway/src/modules/voice/application/service.js";
import type {VoicePorts} from "../apps/gateway/src/modules/voice/ports/context.js";
import type {Device} from "../apps/gateway/src/modules/identity/domain/device.js";
import {AUDIO_MAX_DURATION_MS,AUDIO_MAX_TOTAL_BYTES} from "../apps/gateway/src/modules/voice/domain/audio.js";

function fixture() {
  const device={id:"duration-fixture",token_hash:"synthetic",revoked_at:null,scopes:["activity:view","reply:create"]} as Device;
  const frames:Record<string,unknown>[]=[];
  const transcribe=vi.fn<VoicePorts<string>["transcribe"]>(async ()=>({text:"合成长录音已转写",engine:"primary" as const,primaryError:null}));
  const ports:VoicePorts<string>={ready:()=>true,configured:()=>true,transcribe,device:()=>device,fingerprint:()=>"stable",active:()=>true,hasAssistantQuery:()=>true,
    activity:()=>null,visible:()=>false,requireActivity:()=>{throw Error("unexpected activity");},recordReply:()=>{throw Error("draft must not dispatch");},assistant:async()=>{throw Error("unexpected assistant");},
    send:(_socket,frame)=>frames.push(frame as Record<string,unknown>),socketDevice:()=>device.id,log:()=>{},error:error=>{throw error;},clientError:()=>null};
  const voice=new VoiceService(ports);
  const begin=(duration_ms:number)=>{const audio_id=randomUUID();voice.handleAudioBegin(device,{type:"audio.begin",audio_id,codec:"pcm-s16le",sample_rate:16000,channels:1,duration_ms,submit:false});return audio_id;};
  const chunk=Buffer.alloc(24000);for(let i=0;i<chunk.length;i+=2)chunk.writeInt16LE(i%4?8000:-8000,i);
  return {voice,frames,transcribe,begin,chunk,device};
}

it("accepts and transcribes a full 180-second mono recording without dispatching it",async()=>{
  const f=fixture(),id=f.begin(180000),bytes=16000*2*180;
  try {
    for(let offset=0,seq=0;offset<bytes;offset+=f.chunk.length,seq++)f.voice.handleAudioChunk("socket",f.device,{type:"audio.chunk",audio_id:id,seq,data:f.chunk.subarray(0,Math.min(f.chunk.length,bytes-offset)).toString("base64")});
    f.voice.handleAudioEnd("socket",f.device,{type:"audio.end",audio_id:id});
    await new Promise<void>(resolve=>setImmediate(resolve));
    expect(f.transcribe).toHaveBeenCalledOnce();expect(f.transcribe.mock.calls[0]![0].length).toBe(bytes);
    expect(f.frames).toContainEqual(expect.objectContaining({type:"audio.result",status:"recognized",text:"合成长录音已转写"}));
  } finally {await f.voice.stop();}
});

it("rejects longer declarations and keeps the total PCM byte bound",async()=>{
  const f=fixture();
  try {
    expect(AUDIO_MAX_DURATION_MS).toBe(180000);
    expect(()=>f.begin(180001)).toThrow();
    const id=f.begin(180000);
    for(let bytes=0,seq=0;bytes<=AUDIO_MAX_TOTAL_BYTES;bytes+=f.chunk.length,seq++)f.voice.handleAudioChunk("socket",f.device,{type:"audio.chunk",audio_id:id,seq,data:f.chunk.toString("base64")});
    expect(f.frames).toContainEqual(expect.objectContaining({type:"audio.result",status:"failed",code:"too_large"}));
    expect(f.voice.sessionCount).toBe(0);expect(f.transcribe).not.toHaveBeenCalled();
  } finally {await f.voice.stop();}
});
