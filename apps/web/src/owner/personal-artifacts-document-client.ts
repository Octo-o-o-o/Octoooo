/** Worker lifetime and input bytes are scoped to this preview; no content is sent to a service. */
export function artifactDocumentPreview(bytes:Uint8Array<ArrayBuffer>,signal:AbortSignal):Promise<string>{
  return new Promise((resolve,reject)=>{const worker=new Worker(new URL("./personal-artifacts-document.worker.ts",import.meta.url),{type:"module"});
    const close=()=>{clearTimeout(timer);signal.removeEventListener("abort",cancel);worker.terminate();};
    const cancel=()=>{close();reject(new Error("文档预览已取消。"));};
    signal.addEventListener("abort",cancel,{once:true});const timer=setTimeout(()=>{close();reject(new Error("文档预览超时。"));},10000);
    worker.onmessage=(event:MessageEvent<{text?:string;error?:string}>)=>{close();if(event.data.error)reject(new Error(event.data.error));else if(typeof event.data.text!=="string"||event.data.text.length>8*1024*1024)reject(new Error("文档预览结果无效。"));else resolve(event.data.text);};
    worker.onerror=()=>{close();reject(new Error("文档预览器不可用。"));};
    if(signal.aborted){cancel();return;}const copy=bytes.slice();worker.postMessage(copy.buffer,[copy.buffer]);
  });
}
