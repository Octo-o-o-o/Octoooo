/* One bounded microphone recording, transcribed using this device's existing grant. */
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
const {values}=parseArgs({options:{identity:{type:'string'},ca:{type:'string'}}});
const identity=JSON.parse(readFileSync(values.identity,'utf8').replace(/^\uFEFF/,'')),origin=new URL(identity.gateway);
if(origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||
    (origin.protocol!=='https:'&&!(origin.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(origin.hostname))))throw Error('Invalid device origin');
const chunks=[];let bytes=0;
for await(const b of process.stdin){bytes+=b.length;if(bytes>5760000)throw Error('Recording exceeds 180 seconds');chunks.push(b);}
const pcm=Buffer.concat(chunks);if(pcm.length<8000||pcm.length%2)throw Error('Invalid PCM length');
const socket=new WebSocket(origin.origin.replace(/^http/,'ws')+'/ws',{...(values.ca?{ca:readFileSync(values.ca)}:{}),followRedirects:false,handshakeTimeout:8000,maxPayload:131072});
const audio=randomUUID();let settled=false,authSent=false,started=false;
process.exitCode=1;
const finish=(value)=>{if(settled)return;settled=true;clearTimeout(timer);pcm.fill(0);if(value){console.log(JSON.stringify(value));process.exitCode=0;}else console.error('Device transcription failed; no request was dispatched');socket.terminate();};
const timer=setTimeout(()=>finish(null),90000);
socket.on('message',async wire=>{
 try{
  const m=JSON.parse(String(wire));
  if(m.type==='hello'&&!authSent){authSent=true;socket.send(JSON.stringify({type:'auth',device_id:identity.deviceId,token:identity.token,protocol_version:'1.1.0',capabilities:['device_profile']}));}
  else if(m.type==='auth.ok'&&!started){started=true;
   socket.send(JSON.stringify({type:'agent-input.audio.begin',audio_id:audio,codec:'pcm-s16le',sample_rate:16000,channels:1,duration_ms:Math.ceil(pcm.length/32),conversation_id:randomUUID(),turn_id:randomUUID()}));
   for(let offset=0,seq=0;offset<pcm.length;offset+=2880,seq++)await new Promise((resolve,reject)=>socket.send(JSON.stringify({type:'audio.chunk',audio_id:audio,seq,data:pcm.subarray(offset,offset+2880).toString('base64')}),e=>e?reject(e):resolve()));
   socket.send(JSON.stringify({type:'audio.end',audio_id:audio}));
  }else if(m.type==='audio.result'&&m.audio_id===audio){
   finish(m.status==='recognized'&&typeof m.text==='string'&&m.text.trim()&&Buffer.byteLength(m.text)<=4000?{text:m.text.trim(),audioId:audio,bytes:pcm.length}:null);
  }else if(m.type==='error')finish(null);
 }catch{finish(null);}
});
socket.on('error',()=>finish(null));socket.on('close',()=>finish(null));
