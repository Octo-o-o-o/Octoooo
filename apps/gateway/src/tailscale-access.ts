import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {acquireHomeMaintenanceLease} from './home-maintenance-lease.js';
import {readPrivateFileSync,writePrivateFileExclusive} from './private-fs.js';
const exec=promisify(execFile),digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Status={BackendState?:string;Self?:{ID?:string;DNSName?:string;TailscaleIPs?:string[]}};
type Serve={Web?:Record<string,{Handlers?:Record<string,{Proxy?:string}>}>;TCP?:Record<string,unknown>;AllowFunnel?:Record<string,boolean>};
function executable(){const paths=process.platform==='win32'?[join(process.env.ProgramFiles??'C:\\Program Files','Tailscale','tailscale.exe')]:process.platform==='darwin'?['/Applications/Tailscale.app/Contents/MacOS/Tailscale','/opt/homebrew/bin/tailscale','/usr/local/bin/tailscale']:['/usr/bin/tailscale','/usr/local/bin/tailscale'];const found=paths.find(path=>existsSync(path));if(!found)throw Error('未安装 Tailscale；请在此节点安装并登录后重试');return found;}
async function run(path:string,args:string[]){try{return (await exec(path,args,{timeout:15000,maxBuffer:1024*1024,windowsHide:true,encoding:'utf8'})).stdout;}catch{throw Error('Tailscale 操作未完成；请检查本机客户端登录状态与系统权限');}}
async function verifyGateway(target:string,env:Record<string,string|undefined>){
 if((env.OCTO_HOST??'127.0.0.1')!=='127.0.0.1'||!env.OCTO_OWNER_TOKEN)throw Error('仅支持已配置的 IPv4 loopback 节点');
 const challenge=randomBytes(32).toString('hex');let proof:unknown;
 try{const response=await fetch(target+'/v1/local/identity?challenge='+challenge,{redirect:'error',signal:AbortSignal.timeout(2000)});if(!response.ok)throw Error();proof=(await response.json() as {proof?:unknown}).proof;}catch{throw Error('请先启动此节点，尚未验证本机实例身份');}
 if(typeof proof!=='string'||! /^[a-f0-9]{64}$/.test(proof)||!timingSafeEqual(Buffer.from(proof,'hex'),createHmac('sha256',env.OCTO_OWNER_TOKEN).update('anyvia-desktop-v1:'+challenge).digest()))throw Error('该端口不属于此节点，不会发布映射');
}
export function tailscalePlan(status:Status,serve:Serve,port:number,target:string,owned:{node:string;port:number;target:string}|null){
 const node=status.Self?.ID??'',dns=(status.Self?.DNSName??'').replace(/\.$/,'');if(status.BackendState!=='Running'||!node||!dns)throw Error('请先在本机 Tailscale 客户端登录');
 const key=dns+':'+port,handlers=serve.Web?.[key]?.Handlers,existing=serve.TCP?.[String(port)]||handlers;
 const own=owned?.node===node&&owned.port===port&&handlers&&Object.keys(handlers).length===1&&handlers['/']?.Proxy===owned.target;
 if(existing&&!own)throw Error('该 Tailscale 端口已有其他服务，Anyvia 不会覆盖；请更换 HTTPS 端口');
 if(serve.AllowFunnel?.[key])throw Error('该端口已开启公网 Funnel，请在 Tailscale 中核对；Anyvia 不接管公网映射');
 return {node,port,target,url:`https://${dns}${port===443?'':':'+port}`,visibility:'tailnet-only',owned:!!own,currentTarget:own?owned!.target:null,requiresLoginOnNewMachine:true};
}
/** Fixed CLI operations; no auth keys, node state, routes, DNS or firewall edits. */
export async function tailscaleAccess(home:string,env:Record<string,string|undefined>,input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Tailscale 请求无效');const body=input as Record<string,unknown>;
 if(!['preview','apply','disable'].includes(String(body.action))||Object.keys(body).some(k=>!['action','expected'].includes(k)))throw Error('Tailscale 请求无效');
 const port=Number(env.ANYVIA_TAILSCALE_HTTPS_PORT??443);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Tailscale HTTPS 端口无效');
 const desktopTls=existsSync(join(home,"windows-instance-tls.json"));
 const proxyPort=Number(env.ANYVIA_TAILSCALE_PROXY_PORT??0);
 const target=`http://127.0.0.1:${desktopTls?proxyPort:Number(env.OCTO_PORT??8787)}`;
 // Desktop TLS reaches Serve through the explicitly configured pinned proxy.
 const lease=acquireHomeMaintenanceLease(home);
 try{const path=executable(),status=JSON.parse(await run(path,['status','--json'])) as Status,serve=JSON.parse(await run(path,['serve','status','--json'])||'{}') as Serve;
  if(desktopTls&&(!Number.isInteger(proxyPort)||proxyPort<1||proxyPort>65535)){if(body.action!=="preview")throw Error("请先配置并启动 Tailscale 本机转接端口");return {supported:false,status:status.BackendState??"unknown",message:"请在节点参数配置独立的 Tailscale 本机转接端口并重启。转接器固定验证此安装的 TLS 证书，不改变系统信任。"};}
  const receipt=join(home,`tailscale-anyvia-${digest(status.Self?.ID).slice(0,16)}-${port}.json`),owned=existsSync(receipt)?JSON.parse(readPrivateFileSync(receipt)) as {node:string;port:number;target:string}:null;
  const plan=tailscalePlan(status,serve,port,target,owned),expected=digest({plan,serve,owner:env.OCTO_OWNER_TOKEN??'',intent:env.ANYVIA_TAILSCALE_HTTPS_PORT??'443'});
  if(body.action==='preview'){let ready=true;try{await verifyGateway(target,env);}catch{ready=false;}return {...plan,expected,supported:true,ready,scope:'full-gateway-with-existing-owner-source-device-auth'};}if(body.expected!==expected)throw Error('Tailscale 或节点配置已变化，请重新预览');
  if(body.action==='disable'&&!plan.owned)throw Error('此映射不属于 Anyvia，未做修改');
  if(body.action==='apply')await verifyGateway(target,env);
  if(body.action==='apply'&&!(env.OCTO_WEB_ORIGINS??'').split(',').map(v=>v.trim()).includes(plan.url))throw Error('请先在节点参数中把此 HTTPS 地址加入允许的页面来源，再重新预览');
  await run(path,body.action==='disable'?['serve',`--https=${port}`,'off']:['serve','--bg',`--https=${port}`,target]);
  const after=JSON.parse(await run(path,['serve','status','--json'])||'{}') as Serve,key=new URL(plan.url).hostname+':'+port;
  if(body.action==='apply'&&(after.Web?.[key]?.Handlers?.['/']?.Proxy!==target||after.AllowFunnel?.[key]))throw Error('映射已请求，但回读不一致，请在 Tailscale 中检查');
  if(body.action==='disable'&&(after.Web?.[key]||after.TCP?.[String(port)]))throw Error('映射停止未完成，请在 Tailscale 中检查');
  if(body.action==='apply'){const temporary=join(home,'tailscale-receipt-'+randomUUID()+'.json');writePrivateFileExclusive(temporary,JSON.stringify({node:plan.node,port,target}));renameSync(temporary,receipt);}
  return {...plan,status:body.action==='apply'?'enabled':'disabled'};
 }finally{lease.close();}
}
