import type {PersonalArtifactVersion} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";

export const artifactMemoryLimit=32*1024*1024;
/** Full content verification precedes any preview or download URL. No active document renderer. */
export async function artifactBytes(client:OwnerClient,version:PersonalArtifactVersion,signal:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
  if(version.byteLength>artifactMemoryLimit)throw new Error("此预览器限 32 MiB；更大的文件请从资料附件页流式下载。");
  const query=new URLSearchParams({spaceId:version.spaceId,id:version.attachmentId,revision:String(version.attachmentRevision)});
  const response=await client.downloadAttachment("/v3/owner/personal/attachment-content?"+query,{signal});
  if(!response.body)throw new Error("文件内容不可用。");
  const reader=response.body.getReader(),result=new Uint8Array(version.byteLength);let total=0,success=false;
  try{
    for(;;){const chunk=await reader.read();if(signal.aborted){chunk.value?.fill(0);throw new Error("读取已中断。");}if(chunk.done)break;
      try{if(total+chunk.value.length>result.length)throw new Error("文件大小与版本记录不符。");result.set(chunk.value,total);total+=chunk.value.length;}finally{chunk.value.fill(0);}}
    if(total!==result.length)throw new Error("文件下载不完整。");
    const sha=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",result)),byte=>byte.toString(16).padStart(2,"0")).join("");
    if(signal.aborted)throw new Error("读取已中断。");if(sha!==version.sha256)throw new Error("文件校验失败，已停止预览和保存。");
    success=true;return result;
  }finally{if(!success){result.fill(0);await reader.cancel().catch(()=>undefined);}reader.releaseLock();}
}
export function artifactPreviewKind(mime:string):"text"|"image"|"audio"|"video"|"pdf"|"office"|"unsupported"{
  if(mime==="application/pdf")return "pdf";
  if(["application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation"].includes(mime))return "office";
  if(["text/plain","text/markdown","text/csv","text/html","image/svg+xml","application/json","text/x-diff","text/x-patch"].includes(mime))return "text";
  if(["image/png","image/jpeg","image/gif","image/webp"].includes(mime))return "image";
  if(["audio/mpeg","audio/ogg","audio/wav","audio/mp4"].includes(mime))return "audio";
  if(["video/mp4","video/webm","video/ogg"].includes(mime))return "video";
  return "unsupported";
}
