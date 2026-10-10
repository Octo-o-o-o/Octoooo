import {request} from 'node:https';
import {lookup} from 'node:dns';
import {isIP} from 'node:net';
import {BackupFailure} from './types.js';
export type BackupHttpInput={url:string;method:'GET'|'POST'|'PUT'|'DELETE';headers?:Record<string,string>;body?:Buffer;maxBytes:number;signal:AbortSignal;purpose:'google-api'|'google-token'|'microsoft-api'|'microsoft-token'|'microsoft-signed'};
export type BackupHttpResponse={status:number;headers:Record<string,string>;body:Buffer};
export type BackupHttp=(input:BackupHttpInput)=>Promise<BackupHttpResponse>;
export function isPublicBackupAddress(ip:string):boolean {
 if(isIP(ip)===4){const p=ip.split('.').map(Number);return p[0]!==0&&p[0]!==10&&p[0]!==127&&p[0]!<224&&!(p[0]===169&&p[1]===254)&&!(p[0]===172&&p[1]!>=16&&p[1]!<=31)&&!(p[0]===192&&(p[1]===168||p[1]===0||p[1]===2))&&!(p[0]===100&&p[1]!>=64&&p[1]!<=127)&&!(p[0]===198&&(p[1]===18||p[1]===19||p[1]===51))&&!(p[0]===203&&p[1]===0&&p[2]===113);}
 if(isIP(ip)===6){const v=ip.toLowerCase();return /^[23][0-9a-f]{3}:/.test(v)&&!v.startsWith('2001:db8:')&&!v.startsWith('2001:0:')&&!v.startsWith('2002:');}return false;
}
export function checkedBackupUrl(input:Pick<BackupHttpInput,'url'|'purpose'>):URL {
 const u=new URL(input.url);if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port&&u.port!=='443'||u.href.length>16384||isIP(u.hostname))throw new BackupFailure('configuration','云端地址不在已验证的官方域名范围');
 const allowed=input.purpose==='google-api'?u.hostname==='www.googleapis.com'&&(/^\/drive\/v3\//.test(u.pathname)||/^\/upload\/drive\/v3\//.test(u.pathname)):input.purpose==='google-token'?u.hostname==='oauth2.googleapis.com'&&u.pathname==='/token':input.purpose==='microsoft-api'?u.hostname==='graph.microsoft.com'&&u.pathname.startsWith('/v1.0/'):input.purpose==='microsoft-token'?u.hostname==='login.microsoftonline.com'&&/^\/(common|consumers|organizations|[a-f0-9-]{36})\/oauth2\/v2\.0\/token$/.test(u.pathname):/(^|\.)(up\.1drv\.com|files\.1drv\.com|sharepoint\.com)$/.test(u.hostname);
 if(!allowed)throw new BackupFailure('configuration','云端地址不在已验证的官方域名范围');return u;
}
/** Production transport pins every DNS result to a public IP, rejects redirects, bounds time and bytes. */
export const backupHttp:BackupHttp=async input=>{
 const url=checkedBackupUrl(input);input.signal.throwIfAborted();if(!Number.isSafeInteger(input.maxBytes)||input.maxBytes<0||input.maxBytes>8*1024*1024)throw new BackupFailure('configuration','云端响应上限无效');
 return new Promise((resolve,reject)=>{
  const signal=AbortSignal.any([input.signal,AbortSignal.timeout(30000)]),req=request(url,{method:input.method,headers:input.headers,signal,agent:false,lookup:(hostname,options,done)=>{
   lookup(hostname,{all:true},(error,addresses)=>{if(error||!addresses.length||addresses.some(a=>!isPublicBackupAddress(a.address))){(done as (error:Error)=>void)(new Error('Official endpoint did not resolve to public addresses'));return;}
    if(typeof options==='object'&&options.all)(done as unknown as (error:null,result:typeof addresses)=>void)(null,addresses);else done(null,addresses[0]!.address,addresses[0]!.family);
   });
  }},res=>{const chunks:Buffer[]=[];let bytes=0;res.on('data',(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>input.maxBytes){res.destroy();req.destroy(new Error('Bounded response exceeded'));return;}chunks.push(chunk);});res.once('end',()=>{const headers:Record<string,string>={};for(const name of ['location','range','content-range','retry-after','etag','content-length','content-type']){const value=res.headers[name];if(typeof value==='string')headers[name]=value;}resolve({status:res.statusCode??0,headers,body:Buffer.concat(chunks)});});res.once('error',()=>reject(new BackupFailure('network','云端传输中断，保留原进度以供核对')));});
  req.once('error',()=>reject(new BackupFailure(input.signal.aborted?'cancelled':'network',input.signal.aborted?'备份操作已暂停':'云端请求未完成，不能据此推断文件未上传')));if(input.body)req.end(input.body);else req.end();
 });
};
export function cloudJson<T>(response:BackupHttpResponse,allowed:number[]=[200]):T {if(!allowed.includes(response.status))throw new BackupFailure([401,403].includes(response.status)?'authentication':response.status===429||response.status===507?'quota':'network','云端请求未获确认，请重新核对账户、容量与网络');try{return JSON.parse(response.body.toString('utf8')) as T;}catch{throw new BackupFailure('integrity','云端返回不是有效的预期数据');}}
