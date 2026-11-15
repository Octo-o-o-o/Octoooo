import {createHash,randomUUID} from 'node:crypto';
import {unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {parse} from 'dotenv';
import {ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive} from './private-fs.js';
import {acquireHomeMaintenanceLease} from './home-maintenance-lease.js';
import {settingsRevision} from './settings-update.js';
import {loadConfig} from './config.js';
import {pendingManagedRestore} from './restore-runtime-selection.js';

type Document=Record<string,unknown>|Array<Record<string,unknown>>;
const path=process.platform==='win32'?'C:\\Anyvia\\replace-me':'/replace-me';
const model={credentialFile:path,recipientId:'replace-me',maxOutputTokens:1024,maxCostMicros:500000};
const basic={root:path,executable:path,hostId:'replace-me',maxRuntimes:1};
export const agentProfileKinds=[
 {key:'ANYVIA_CODEX_CONNECTIONS_FILE',label:'Codex',template:{...basic,binaryVersion:'codex-cli 0.0.0',binarySHA256:'',schemaDigest:''}},
 {key:'ANYVIA_CLAUDE_CONNECTIONS_FILE',label:'Claude',template:[{id:'replace-me',...basic}]},
 {key:'ANYVIA_ACP_CONNECTIONS_FILE',label:'ACP / Antigravity / Gemini / Cursor / Hermes / Grok',template:[{id:'replace-me',provider:'generic-acp',...basic,args:[],version:'replace-me',files:[{path,sha256:''}]}],optional:{grok:{credentialFile:path,maxOutputTokens:1024}},nestedOptional:{grok:{proxy:'http://127.0.0.1:8080'}}},
 {key:'ANYVIA_OPENCODE_CONNECTION_FILE',label:'OpenCode',template:basic},
 {key:'ANYVIA_OPENCLAW_CONNECTION_FILE',label:'OpenClaw',template:{url:'wss://replace-me.invalid',hostId:'replace-me',token:'',bindingKey:''}},
 {key:'ANYVIA_CONTROLLED_CODEX_FILE',label:'受管 Codex · Linux',platform:'linux',template:{root:path,codex:path,bridge:path,hostId:'replace-me'}},
 {key:'ANYVIA_CLAUDE_MAC_SCOPE_FILE',label:'Claude · macOS 原生隔离',platform:'darwin',template:{root:path,executable:path,profileId:'replace-me',hostId:'replace-me'}},
 {key:'ANYVIA_OPENCODE_MAC_SCOPE_FILE',label:'OpenCode · macOS 原生隔离',platform:'darwin',template:{root:path,executable:path,profileId:'replace-me',hostId:'replace-me'},optional:{model}},
 {key:'ANYVIA_OPENCODE_LINUX_SCOPE_FILE',label:'OpenCode · Linux 原生隔离',platform:'linux',template:{root:path,binary:path,ingress:path,cleanup:path,hostId:'replace-me'},optional:{model}},
 {key:'ANYVIA_OPENCLAW_MAC_SCOPE_FILE',label:'OpenClaw · macOS 原生隔离',platform:'darwin',template:{deployment:{root:path,node:path,closureRoot:path,closureManifest:path,closureDigest:''},hostId:'replace-me',model}},
 {key:'ANYVIA_OPENCLAW_LINUX_SCOPE_FILE',label:'OpenClaw · Linux 原生隔离',platform:'linux',template:{deployment:{root:path,node:path,closureRoot:path,closureManifest:path,closureDigest:'',ingress:path,cleanup:path},hostId:'replace-me',model}},
];
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
function mask(key:string,document:Document){const result=structuredClone(document);if(key==='ANYVIA_OPENCLAW_CONNECTION_FILE'&&!Array.isArray(result)){result.token='';result.bindingKey='';}return result;}
/** Stages a new immutable private profile, then native callers use the existing
 * settings CAS + owned restart. Original external profile files are never edited.
 * Loading/validating a profile does not diagnose, log in, or authorize execution. */
export function agentProfileCommand(home:string,envFile:string,resourcesRoot:string,input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Agent 配置请求无效');const body=input as Record<string,unknown>;
 if(Object.keys(body).some(k=>!['action','key','expectedRevision','document'].includes(k)))throw Error('Agent 配置字段无效');
 if(body.action==='list')return {kinds:agentProfileKinds.map(kind=>({...kind,available:!kind.platform||kind.platform===process.platform})),authorization:'配置不代表登录、执行许可或隔离验证'};
 const kind=agentProfileKinds.find(k=>k.key===body.key);if(!kind||kind.platform&&kind.platform!==process.platform)throw Error('此 Agent profile 不适用于当前平台');
 const content=readPrivateFileSync(envFile),env=parse(content),source=env[kind.key];
 const raw=source?readPrivateFileSync(source):'';if(Buffer.byteLength(raw)>65536)throw Error('Agent profile 超过大小上限');
 const document=(raw?JSON.parse(raw):structuredClone(kind.template)) as Document;
 const revision=digest(settingsRevision(content)+'\0'+raw);
 if(body.action==='read')return {revision,document:mask(kind.key,document),configured:!!source,secretFields:kind.key==='ANYVIA_OPENCLAW_CONNECTION_FILE'?['token','bindingKey']:[],kind};
 if(body.action!=='stage'||body.expectedRevision!==revision)throw Error('Agent 配置已变化，请重新读取');
 if(!body.document||typeof body.document!=='object'||Buffer.byteLength(JSON.stringify(body.document))>65536)throw Error('Agent profile 内容无效');
 const next=structuredClone(body.document) as Document;
 if(kind.key==='ANYVIA_OPENCLAW_CONNECTION_FILE'&&!Array.isArray(next)&&!Array.isArray(document)){
  if(raw&&(next.url!==document.url||next.hostId!==document.hostId)&&(!next.token||!next.bindingKey))throw Error('OpenClaw 地址或身份改变时必须明确填写新的 token 和绑定密钥');
  for(const key of ['token','bindingKey'])if(raw&&next[key]==='')next[key]=document[key];
 }
 const lease=acquireHomeMaintenanceLease(home);
 try{
  if(pendingManagedRestore(home))throw Error('请先完成恢复维护');
  if(readPrivateFileSync(envFile)!==content||source&&readPrivateFileSync(source)!==raw)throw Error('配置已变化，请重新读取');
  const directory=join(home,'agent-profiles');ensurePrivateDirectory(directory);const candidate=join(directory,randomUUID()+'.json');
  writePrivateFileExclusive(candidate,JSON.stringify(next));
  // Reuse all actual runtime parsers, including platform/shape restrictions.
  try{loadConfig({...env,[kind.key]:candidate,OCTO_DB_PATH:env.OCTO_DB_PATH??join(home,'data/gateway.sqlite'),OCTO_EVENT_LOG:env.OCTO_EVENT_LOG??join(home,'logs/events.jsonl'),OCTO_DEVICES_PATH:env.OCTO_DEVICES_PATH??join(resourcesRoot,'devices.yaml')},home,{envFile,resourcesRoot});}catch(error){unlinkSync(candidate);throw error;}
  return {expectedRevision:settingsRevision(content),updates:{[kind.key]:candidate}};
 }finally{lease.close();}
}
