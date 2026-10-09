import { Buffer } from 'node:buffer';
import { setTimeout, clearTimeout } from 'node:timers';
import { randomUUID } from 'node:crypto';
/** Captured stdout is PRIVATE protocol; normal Gateway stdout is redirected to stderr by bootstrap. */
export function createDesktopChannel(input, writePrivate, { timeoutMs = 18000 } = {}) {
  let session = null, closed = false, buffer = Buffer.alloc(0), pending = null;
  const fail = () => { closed = true; session = null; buffer.fill(0); buffer = Buffer.alloc(0); if (pending) { const p=pending; pending=null; p.finish(new Error('Desktop OS channel unavailable')); } };
  const data = chunk => {
    if (closed) return;
    if (buffer.length + chunk.length > 8192) { fail(); return; }
    buffer = Buffer.concat([buffer,chunk]);
    for (;;) {
      const end=buffer.indexOf(10); if(end<0)break;
      const frame=buffer.subarray(0,end); let message;
      try { message=JSON.parse(frame.toString('utf8')); } catch { fail(); return; }
      const rest=Buffer.from(buffer.subarray(end+1)); buffer.fill(0); buffer=rest;
      if (!message || typeof message!=='object' || message.version!==1) { fail(); return; }
      if(message.type==='hello' && !session && !pending && typeof message.session==='string' && /^[a-f0-9-]{36}$/.test(message.session)) { session=message.session; continue; }
      if(!pending || message.type!=='result' || message.session!==session || message.id!==pending.id) { fail(); return; }
      const p=pending; pending=null; p.finish(null,message.result);
    }
  };
  input.on('data',data); input.on('end',fail); input.on('error',fail);
  return {
    available: () => !closed && !!session,
    request: (value,signal) => new Promise((resolve,reject) => {
      if(closed || !session || pending || signal.aborted) { reject(new Error('Desktop OS channel unavailable or busy')); return; }
      const id=randomUUID(); const bytes=Buffer.from(JSON.stringify({version:1,type:'request',session,id,value})+'\n');
      if(bytes.length>4096) { bytes.fill(0); reject(new Error('Desktop OS request too large')); return; }
      let timer;
      const abort=() => {
        // End this capability on cancellation. A late write result is unknown, never reused by next request.
        fail();
      };
      const finish=(error,result) => { clearTimeout(timer); signal.removeEventListener('abort',abort); if(error)reject(error); else resolve(result); };
      pending={id,finish}; timer=setTimeout(abort,timeoutMs); signal.addEventListener('abort',abort,{once:true});
      try { writePrivate(bytes,error=>{bytes.fill(0);if(error)fail();}); } catch { bytes.fill(0);fail(); }
    }),
    dispose: () => { fail(); input.off('data',data);input.off('end',fail);input.off('error',fail);input.pause(); },
  };
}
