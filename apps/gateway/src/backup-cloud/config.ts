import {isAbsolute,resolve,relative} from 'node:path';
import {readPrivateFileSync} from '../private-fs.js';
import {BackupFailure,type BackupConfiguration,type BackupProfile} from './types.js';
const fail=():never=>{throw new BackupFailure('configuration','备份配置无效；请在节点上核对独立私有配置文件');};
const exact=(o:Record<string,unknown>,keys:string[])=>Object.keys(o).every(k=>keys.includes(k));
const path=(v:unknown):v is string=>typeof v==='string'&&isAbsolute(v)&&resolve(v)===v&&!/[\r\n\0]/.test(v);
const int=(v:unknown,min:number,max:number)=>Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=max;
const inside=(a:string,b:string)=>{const r=relative(a,b);return r===''||!r.startsWith('..')&&!isAbsolute(r);};
/** No implicit account discovery. Only this operator-selected file can name cloud credentials. */
export function parseBackupConfiguration(file:string|undefined):BackupConfiguration|undefined {
 if(file===undefined)return undefined;if(!path(file))return fail();const raw=readPrivateFileSync(file);if(Buffer.byteLength(raw)>65536)return fail();let x:unknown;try{x=JSON.parse(raw);}catch{return fail();}
 if(!x||typeof x!=='object'||Array.isArray(x))return fail();const config=x as Record<string,unknown>;
 if(!exact(config,['root','profiles'])||!path(config.root)||!Array.isArray(config.profiles)||config.profiles.length>8)return fail();const seen=new Set<string>();
 const profiles=config.profiles.map((v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))return fail();const p=v as Record<string,unknown>;
  if(!exact(p,['id','label','provider','maxBytes','maxTotalBytes','retentionCount',...(p.provider==='directory'?['directory']:['credentialFile','oauth'])])||typeof p.id!=='string'||!/^[a-z][a-z0-9-]{0,39}$/.test(p.id)||seen.has(p.id)||typeof p.label!=='string'||!p.label.trim()||p.label.length>100||!int(p.maxBytes,1024*1024,1024*1024*1024)||!int(p.maxTotalBytes,Number(p.maxBytes),20*1024*1024*1024)||!int(p.retentionCount,1,100))return fail();seen.add(p.id);
  if(p.provider==='directory'){if(!path(p.directory)||inside(config.root as string,p.directory)||inside(p.directory,config.root as string))return fail();}
  else {if(!['google-drive','onedrive'].includes(String(p.provider))||!path(p.credentialFile)||inside(config.root as string,p.credentialFile)||!p.oauth||typeof p.oauth!=='object'||Array.isArray(p.oauth))return fail();const o=p.oauth as Record<string,unknown>;
   if(!exact(o,['clientId','clientSecretFile','redirectUri','tenant'])||typeof o.clientId!=='string'||! /^[a-zA-Z0-9._-]{1,256}$/.test(o.clientId)||o.clientSecretFile!==undefined&&!path(o.clientSecretFile)||typeof o.redirectUri!=='string'||o.tenant!==undefined&&(p.provider!=='onedrive'||typeof o.tenant!=='string'||! /^(common|consumers|organizations|[a-f0-9-]{36})$/.test(o.tenant)))return fail();
   let u:URL;try{u=new URL(o.redirectUri);}catch{return fail();}if(u.username||u.password||u.search||u.hash||u.pathname!=='/owner'||u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))return fail();
  }return structuredClone(p) as unknown as BackupProfile;
 });
 const privatePaths:string[]=[];for(const p of profiles)if(p.provider!=='directory')for(const value of [p.credentialFile,...(p.oauth.clientSecretFile?[p.oauth.clientSecretFile]:[])]){if(value===file||inside(config.root as string,value)||privatePaths.includes(value))return fail();privatePaths.push(value);}
 const directories=profiles.filter((p):p is Extract<BackupProfile,{provider:'directory'}>=>p.provider==='directory');for(let i=0;i<directories.length;i++)for(let j=i+1;j<directories.length;j++)if(inside(directories[i]!.directory,directories[j]!.directory)||inside(directories[j]!.directory,directories[i]!.directory))return fail();
 for(const a of profiles){if(a.provider!=='directory')continue;for(const b of profiles)if(b.provider!=='directory'&&(inside(a.directory,b.credentialFile)||b.oauth.clientSecretFile&&inside(a.directory,b.oauth.clientSecretFile)))return fail();}
 return {root:config.root as string,profiles};
}

/** The transfer/control roots cannot contain runtime inputs, or become children of the attachment store. */
export function assertBackupRuntimeSeparation(config:BackupConfiguration,protectedPaths:string[]){
 const roots=[config.root,...config.profiles.filter((p):p is Extract<BackupProfile,{provider:'directory'}>=>p.provider==='directory').map(p=>p.directory)];
 for(const root of roots)for(const raw of protectedPaths){const protectedPath=resolve(raw);if(inside(root,protectedPath)||inside(protectedPath,root))throw new BackupFailure('configuration','备份控制或目标目录与节点运行资料重叠');}
 for(const profile of config.profiles)if(profile.provider!=='directory'){for(const file of [profile.credentialFile,...(profile.oauth.clientSecretFile?[profile.oauth.clientSecretFile]:[])])for(const raw of protectedPaths)if(inside(resolve(raw),file)||resolve(raw)===file)throw new BackupFailure('configuration','备份账户文件与节点运行资料重叠');}
}
