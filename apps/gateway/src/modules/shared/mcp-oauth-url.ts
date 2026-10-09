import {ClientError} from "./client-error.js";
export function canonicalMcpUrl(value:unknown,allowLoopback=false):string {
 if(typeof value!=="string"||value.length>2048)throw new ClientError("OAuth URL无效",400);let url:URL;try{url=new URL(value);}catch{throw new ClientError("OAuth URL无效",400);}
 const loopback=url.protocol==="http:"&&["127.0.0.1","[::1]"].includes(url.hostname);
 if(url.href!==value||url.username||url.password||url.hash||url.search||url.protocol!=="https:"&&!(allowLoopback&&loopback))throw new ClientError("OAuth URL必须是规范HTTPS地址或显式本机回环地址",400);return url.href;
}
export function canonicalMcpRedirect(value:unknown,allowLoopback=false):string {
 if(typeof value!=="string"||value.length>2048)throw new ClientError("OAuth回调无效",400);let url:URL;try{url=new URL(value);}catch{throw new ClientError("OAuth回调无效",400);}
 const query=url.search;url.search="";canonicalMcpUrl(url.href,allowLoopback);if(url.href+query!==value||/[\r\n]/.test(value))throw new ClientError("OAuth回调必须精确规范且不含片段",400);const parsed=new URL(value);if(["code","error","state","iss"].some(key=>parsed.searchParams.has(key)))throw new ClientError("OAuth回调不能预置授权响应字段",400);return value;
}
