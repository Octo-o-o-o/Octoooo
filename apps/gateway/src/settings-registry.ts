import {parse} from "dotenv";
import {isAbsolute} from "node:path";

export interface SettingDefinition {key:string;label:string;group:string;type:"text"|"integer"|"boolean"|"path"|"url"|"secret";defaultValue:string|null;portable:boolean;minimum?:number;maximum?:number;choices?:string[]}
const field=(key:string,label:string,group:string,type:SettingDefinition["type"],defaultValue:string|null=null,portable=false,extra:Partial<SettingDefinition>={}):SettingDefinition=>({key,label,group,type,defaultValue,portable,...extra});
const integer=(key:string,label:string,group:string,value:number,min:number,max:number,portable=true)=>field(key,label,group,"integer",String(value),portable,{minimum:min,maximum:max});
const flag=(key:string,label:string,group:string,value=false,portable=false)=>field(key,label,group,"boolean",String(value),portable);
/** Only existing runtime readers, or bounded readers added alongside this
 * registry. Instance tokens, maintenance proofs and gate overrides are absent. */
export const settingsRegistry:readonly SettingDefinition[]=[
 integer("ANYVIA_TAILSCALE_HTTPS_PORT","Tailscale HTTPS 入口端口（恢复后需单独启用）","network",443,1,65535,true),
 integer("ANYVIA_TAILSCALE_PROXY_PORT","Tailscale 本机 TLS 转接端口（0 为关闭，Windows 接入时设置独立端口）","network",0,0,65535,false),
 integer("OCTO_PORT","本机端口","network",8787,1,65535,false),
 field("OCTO_WEB_ORIGINS","允许的 HTTPS 页面来源（逗号分隔）","network","text"),
 integer("OCTO_PAIRING_TTL_MS","设备配对有效期（毫秒）","devices",600000,60000,600000),
 integer("OCTO_MAX_BODY_BYTES","普通请求正文上限（字节）","network",32768,1024,32768),
 flag("OCTO_SESSION_SCAN","观察本机 Agent 会话","agents",true),
 integer("OCTO_SESSION_SCAN_INTERVAL_MS","会话观察间隔（毫秒）","agents",60000,30000,3600000),
 field("OCTO_SESSION_HOME","会话观察根目录","agents","path"),
 field("OCTO_QUOTA_OFFICIAL","读取官方用量","usage","text","1",false,{choices:["0","1"]}),
 integer("OCTO_QUOTA_INTERVAL_MS","用量刷新间隔（毫秒）","usage",300000,60000,86400000),
 integer("OCTO_QUOTA_TIMEOUT_MS","用量查询超时（毫秒）","usage",90000,1000,300000),
 field("OCTO_QUOTA_STALE_MS","用量过期时间（毫秒；默认至少 900000，或刷新间隔的三倍）","usage","integer",null,true,{minimum:1000,maximum:604800000}),
 field("OCTO_CLAUDE_USAGE_FILE","Claude 用量文件","usage","path"),
 field("OCTO_QUOTA_COMMAND","本机用量命令（本机执行）","usage","text"),
 flag("OCTO_CONSUMPTION_ENABLED","启用消耗统计","usage"),
 field("OCTO_CONSUMPTION_EXECUTABLE","消耗统计工具","usage","path"),
 field("OCTO_CONSUMPTION_SHA256","统计工具 SHA-256","usage","text"),
 field("OCTO_CONSUMPTION_PROVIDERS","消耗统计来源","usage","text","codex,claude",true),
 field("OCTO_CONSUMPTION_TIME_ZONE","消耗统计时区","usage","text",null,true),
 field("OCTO_CONSUMPTION_DATASET_ID","消耗数据集名称","usage","text","local-native",true),
 field("OCTO_STT_COMMAND","本机语音转写命令","speech","text"),
 field("OCTO_STT_FALLBACK_COMMAND","转写失败备用命令","speech","text"),
 integer("OCTO_STT_TIMEOUT_MS","语音转写超时（毫秒）","speech",60000,1000,600000),
 field("OCTO_ASSISTANT_LLM_BASE_URL","意图模型 API 地址","api","url","https://api.deepseek.com",true),
 field("OCTO_ASSISTANT_LLM_MODEL","意图模型名称","api","text","deepseek-flash",true),
 field("OCTO_ASSISTANT_LLM_API_KEY","意图模型 API key","api","secret"),
 integer("OCTO_ASSISTANT_LLM_TIMEOUT_MS","意图模型超时（毫秒）","api",2500,500,300000),
 field("OCTO_PERSONAL_BACKUP_CONFIG","备份目标配置文件","backup","path"),
 field("OCTO_SAYDO_B1_MODEL_CONFIG","SayDo 模型配置文件","api","path"),
 flag("OCTO_PERSONAL_LOCAL_UNLOCK","允许本机便利解锁（仍需系统登记）","authorization"),
 field("OCTO_PERSONAL_WEBAUTHN_ORIGIN","认证器来源","authorization","url"),
 field("OCTO_PERSONAL_WEBAUTHN_RP_ID","认证器 RP 主机名","authorization","text"),
 ...["ISSUER","RESOURCE","OWNER_APPLICATION"].map(key=>field("OCTO_PERSONAL_MCP_"+key,"MCP "+key,"mcp","url")),
 field("OCTO_PERSONAL_MCP_ALLOWED_ORIGINS","MCP 允许的页面来源","mcp","text"),
 ...["CODEX_CONNECTIONS","ACP_CONNECTIONS","CLAUDE_CONNECTIONS","OPENCODE_CONNECTION","OPENCLAW_CONNECTION","CONTROLLED_CODEX","CLAUDE_MAC_SCOPE","OPENCODE_MAC_SCOPE","OPENCODE_LINUX_SCOPE","OPENCLAW_MAC_SCOPE","OPENCLAW_LINUX_SCOPE"].map(key=>field("ANYVIA_"+key+"_FILE",key.replaceAll("_"," ")+" 配置文件","agents","path")),
 ...["CONNECTORS","SOURCE_CONNECTORS","SOURCE_DELIVERIES"].map(key=>field("OCTO_"+key+"_FILE",key+" 配置文件","connections","path")),
 field("OCTO_FEISHU_APP_ID","飞书应用 ID","notifications","text"),
 field("OCTO_FEISHU_APP_SECRET","飞书应用密钥","notifications","secret"),
 field("OCTO_FEISHU_TENANT","飞书租户","notifications","text"),
 field("OCTO_NTFY_SERVER","ntfy 服务地址","notifications","url"),
 field("OCTO_NTFY_TOPIC","ntfy 主题","notifications","text"),
 field("OCTO_NTFY_TOKEN","ntfy 访问令牌","notifications","secret"),
 integer("OCTO_NTFY_PRIORITY","通知优先级","notifications",3,1,5),
 field("OCTO_CALLBACK_BASE_URL","通知回调地址","notifications","url"),
 field("OCTO_CALLBACK_SECRET","通知回调签名密钥","notifications","secret"),
 flag("OCTO_DEVICE_TLS_ENABLED","启用设备 TLS 接入","network"),
 field("OCTO_DEVICE_TLS_HOST","设备 TLS 监听地址","network","text"),
 field("OCTO_DEVICE_TLS_PORT","设备 TLS 端口","network","integer",null,false,{minimum:1,maximum:65535}),
 field("OCTO_DEVICE_TLS_KEY_FILE","设备 TLS 私钥文件","network","path"),
 field("OCTO_DEVICE_TLS_CERT_FILE","设备 TLS 证书文件","network","path"),
];
export const settingDefinition=(key:string)=>settingsRegistry.find(field=>field.key===key);
export function validateSetting(key:string,value:unknown):string|null {
 const field=settingDefinition(key);if(!field)throw Error("此参数不在可配置范围内");
 if(value===null)return null;
 if(typeof value!=="string"||value.length>8192||/[\r\n\0]/.test(value))throw Error(`${field.label}格式无效`);
 if(field.type==="boolean"&&!['true','false'].includes(value)||field.choices&&!field.choices.includes(value))throw Error(`${field.label}选项无效`);
 if(field.type==="integer"&&(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<field.minimum!||Number(value)>field.maximum!))throw Error(`${field.label}超出范围`);
 if(field.type==="path"&&!isAbsolute(value))throw Error(`${field.label}需要本机绝对路径`);
 if(field.type==="url"){const u=new URL(value);if(u.username||u.password||u.hash||u.protocol!=="https:"&&!(u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname)))throw Error(`${field.label}需要 HTTPS 或本机地址`);}
 return value;
}
export function encodeSetting(key:string,value:string):string {
 for(const line of [`${key}='${value}'`,`${key}=\`${value}\``,`${key}=${value}`])if(parse(line)[key]===value)return line;
 throw Error("配置值无法无损保存");
}
export function settingsView(saved:Record<string,string|undefined>){return settingsRegistry.map(field=>({...field,value:field.type==="secret"?null:saved[field.key]??field.defaultValue,configured:saved[field.key]!==undefined,source:saved[field.key]===undefined?"default":"node",applyMode:"restart",platform:process.platform}));}
export function settingInteger(env:NodeJS.ProcessEnv,key:string):number {const value=env[key]??settingDefinition(key)?.defaultValue;if(typeof value!=="string")throw Error("配置默认值缺失");validateSetting(key,value);return Number(value);}
