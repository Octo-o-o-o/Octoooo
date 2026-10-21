import {createCipheriv,createDecipheriv,createHash,randomBytes,scrypt} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {parse} from 'dotenv';
import {assertSafeReadableFile,readRegularFileBuffer,writePrivateFileExclusive} from './private-fs.js';
import {settingsRegistry,settingDefinition,validateSetting} from './settings-registry.js';
import {settingsChanges,settingsContent,settingsCompanions,settingsRevision,credentialBindings as bindings} from './settings-update.js';

const magic=Buffer.from('AVSC0001'),limit=1024*1024;
type Package={version:1;kind:'node-settings';platform:string;createdAt:string;settings:Record<string,string>;bindings:Record<string,Record<string,string|null>>};
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('配置包请求无效');return value as Record<string,unknown>;}
function keys(value:unknown):string[]{if(!Array.isArray(value)||value.length>100||new Set(value).size!==value.length||value.some(v=>typeof v!=='string'||!settingDefinition(v)))throw Error('请选择已登记的参数');return value as string[];}
function phrase(value:unknown):string{if(typeof value!=='string'||Buffer.byteLength(value)<12||Buffer.byteLength(value)>1024)throw Error('文件口令需为 12–1024 字节');return value;}
async function derive(value:string,salt:Buffer):Promise<Buffer>{return new Promise((resolve,reject)=>scrypt(value,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(key)));}
const effective=(saved:Record<string,string>,key:string)=>saved[key]??settingDefinition(key)?.defaultValue??null;
export async function sealSettings(pack:Package,password:string):Promise<Buffer>{
 const salt=randomBytes(16),nonce=randomBytes(12),header=Buffer.concat([magic,salt,nonce]),key=await derive(phrase(password),salt),plain=Buffer.from(JSON.stringify(pack));
 try{if(plain.length>limit)throw Error('配置包过大');const cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(header);return Buffer.concat([header,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);}finally{key.fill(0);plain.fill(0);}
}
export async function openSettings(bytes:Buffer,password:string):Promise<Package>{
 if(bytes.length>limit+52||bytes.length<54||!bytes.subarray(0,8).equals(magic))throw Error('不是支持的加密配置包');
 const key=await derive(phrase(password),bytes.subarray(8,24));let plain:Buffer|undefined;
 try{const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(24,36));cipher.setAAD(bytes.subarray(0,36));cipher.setAuthTag(bytes.subarray(-16));plain=Buffer.concat([cipher.update(bytes.subarray(36,-16)),cipher.final()]);const pack=object(JSON.parse(plain.toString('utf8')));
  if(Object.keys(pack).sort().join(',')!=='bindings,createdAt,kind,platform,settings,version'||pack.version!==1||pack.kind!=='node-settings'||typeof pack.platform!=='string'||typeof pack.createdAt!=='string')throw Error('配置包格式无效');
  const settings=object(pack.settings);keys(Object.keys(settings));for(const [key,value] of Object.entries(settings)){if(typeof value!=='string'||value.length>8192||/[\r\n\0]/.test(value))throw Error('配置包参数无效');if(settingDefinition(key)?.portable)validateSetting(key,value);}
  const bound=object(pack.bindings);for(const [key,value] of Object.entries(bound)){if(!bindings[key]||!Object.hasOwn(settings,key))throw Error('密钥绑定无效');const fields=object(value);if(Object.keys(fields).sort().join(',')!==[...bindings[key]!].sort().join(',')||Object.values(fields).some(v=>v!==null&&typeof v!=='string'))throw Error('密钥绑定无效');}
  for(const key of Object.keys(settings))if(settingDefinition(key)?.type==='secret'&&!bound[key])throw Error('密钥缺少来源绑定');
  return pack as unknown as Package;
 }catch{throw Error('配置包口令错误、内容损坏或版本不支持');}finally{key.fill(0);plain?.fill(0);}
}
export function exportSettings(content:string,selected:string[]):Package{
 keys(selected);const saved=parse(content),settings:Record<string,string>={},bound:Package['bindings']={};
 for(const key of selected){if(saved[key]===undefined)continue;settings[key]=saved[key]!;if(settingDefinition(key)?.type==='secret'){if(!bindings[key])throw Error('此密钥不支持导出');bound[key]=Object.fromEntries(bindings[key]!.map(k=>[k,effective(saved,k)]));}}
 return {version:1,kind:'node-settings',platform:process.platform,createdAt:new Date().toISOString(),settings,bindings:bound};
}
/** Merge keeps target values. Replace affects selected, present values only.
 * Machine paths, commands and authority settings remain local. Credentials
 * require separate explicit rebinding, never activation by ordinary import. */
export function planSettings(pack:Package,content:string,selected:string[],mode:unknown,confirmedCredentials:string[]=[]){
 keys(selected);keys(confirmedCredentials);if(mode!=='merge'&&mode!=='replace')throw Error('请选择 merge 或 replace');
 const saved=parse(content),updates:Record<string,string|null>={},items:Array<{key:string;status:string}>=[];
 for(const key of selected){const field=settingDefinition(key)!,value=pack.settings[key];if(value===undefined){items.push({key,status:'absent-kept'});continue;}
  if(field.type==='secret'&&!confirmedCredentials.includes(key)){items.push({key,status:'credential-pending-rebind'});continue;}
  if(!field.portable&&field.type!=='secret'){items.push({key,status:'configure-on-target'});continue;}
  if(mode==='merge'&&saved[key]!==undefined){items.push({key,status:saved[key]===value?'unchanged':'target-kept'});continue;}
  validateSetting(key,value);updates[key]=value;items.push({key,status:saved[key]===value?'unchanged':'selected'});
 }
 const after=parse(settingsContent(content,updates));
 for(const key of Object.keys(updates))if(settingDefinition(key)?.type==='secret'){
  const bound=pack.bindings[key];if(!bound||Object.entries(bound).some(([k,v])=>effective(after,k)!==v))throw Error('密钥服务绑定与目标配置不一致；先选择匹配的 API 地址或应用身份');
 }
 const planned=settingsCompanions(content,updates);return {updates:planned,items,changes:settingsChanges(content,planned)};
}
function input(raw:unknown){const body=object(raw);if(Object.keys(body).some(k=>!['action','path','phrase','confirmation','keys','mode','expectedRevision','archiveSha256','confirmedCredentials'].includes(k)))throw Error('配置包参数无效');if(typeof body.path!=='string'||!isAbsolute(body.path))throw Error('请选择本机完整文件路径');return body;}
async function readPack(body:Record<string,unknown>){const path=body.path as string;if(assertSafeReadableFile(path).size>limit+52)throw Error('配置包过大');const bytes=readRegularFileBuffer(path);try{return {pack:await openSettings(bytes,phrase(body.phrase)),sha256:createHash('sha256').update(bytes).digest('hex')};}finally{bytes.fill(0);}}
export async function settingsTransfer(content:string,raw:unknown){
 const body=input(raw);
 if(body.action==='export'){if(body.phrase!==body.confirmation)throw Error('两次文件口令不一致');const pack=exportSettings(content,keys(body.keys)),bytes=await sealSettings(pack,phrase(body.phrase));try{await openSettings(bytes,phrase(body.phrase));writePrivateFileExclusive(body.path as string,bytes);return {status:'exported',count:Object.keys(pack.settings).length,sha256:createHash('sha256').update(bytes).digest('hex')};}finally{bytes.fill(0);}}
 if(body.action!=='preview')throw Error('配置包操作无效');const {pack,sha256}=await readPack(body);
 const selected=body.keys===undefined?[]:keys(body.keys),plan=planSettings(pack,content,selected,body.mode??'merge',body.confirmedCredentials===undefined?[]:keys(body.confirmedCredentials));
 return {status:'preview',revision:settingsRevision(content),archiveSha256:sha256,platform:pack.platform,createdAt:pack.createdAt,fields:Object.keys(pack.settings).map(key=>{const field=settingDefinition(key)!;return {key,label:field.label,secret:field.type==='secret',portable:field.portable,value:field.type==='secret'?null:pack.settings[key],binding:pack.bindings[key]??null};}),items:plan.items,changes:plan.changes};
}
export async function importedSettingsUpdate(content:string,raw:unknown){const body=input(raw);if(body.action!=='apply'||body.expectedRevision!==settingsRevision(content))throw Error('设置版本已变化，请重新预览');const {pack,sha256}=await readPack(body);if(body.archiveSha256!==sha256)throw Error('配置包已变化，请重新预览');return planSettings(pack,content,keys(body.keys),body.mode,body.confirmedCredentials===undefined?[]:keys(body.confirmedCredentials)).updates;}
export const transferableSettings=()=>settingsRegistry.filter(f=>f.portable||f.type==='secret').map(f=>f.key);
