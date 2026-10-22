import {parse} from "dotenv";
import {createHash} from "node:crypto";
import {encodeSetting,settingDefinition,validateSetting} from "./settings-registry.js";
export const settingsRevision=(content:string)=>createHash("sha256").update(content).digest("hex");
export const credentialBindings:Record<string,string[]>={OCTO_ASSISTANT_LLM_API_KEY:['OCTO_ASSISTANT_LLM_BASE_URL'],OCTO_FEISHU_APP_SECRET:['OCTO_FEISHU_APP_ID','OCTO_FEISHU_TENANT'],OCTO_NTFY_TOKEN:['OCTO_NTFY_SERVER','OCTO_NTFY_TOPIC'],OCTO_CALLBACK_SECRET:['OCTO_CALLBACK_BASE_URL']};
/** Keep the explicit endpoint in sync with the same port plan in preview/apply. */
export function settingsCompanions(content:string,updates:Record<string,string|null>):Record<string,string|null>{
 const current=parse(content),result={...updates};
 if(Object.hasOwn(updates,"OCTO_PORT")&&current.OCTO_URL){const url=new URL(current.OCTO_URL);url.port=updates.OCTO_PORT??"8787";result.OCTO_URL=url.origin;}
 return result;
}
export function parseSettingsUpdate(raw:unknown,content:string):Record<string,string|null>{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("设置请求无效");const body=raw as Record<string,unknown>;
 if(Object.keys(body).sort().join(",")!=="expectedRevision,updates"||body.expectedRevision!==settingsRevision(content))throw Error("设置版本已变化，请重新读取并预览");
 if(!body.updates||typeof body.updates!=="object"||Array.isArray(body.updates)||Object.keys(body.updates).length<1||Object.keys(body.updates).length>100)throw Error("设置变更范围无效");
 return Object.fromEntries(Object.entries(body.updates).map(([key,value])=>[key,validateSetting(key,value)]));
}
export function settingsContent(content:string,updates:Record<string,string|null>):string {
 const retained=content.split(/\r?\n/).filter(line=>{const key=/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=/.exec(line)?.[1];return key===undefined||!Object.hasOwn(updates,key);}).join("\n");
 const output=retained+"\n"+Object.entries(updates).filter(([,value])=>value!==null).map(([key,value])=>encodeSetting(key,value!)).join("\n")+"\n";
 const expected=parse(content);for(const [key,value] of Object.entries(updates)){if(value===null)delete expected[key];else expected[key]=value;}
 const before=parse(content),effective=(value:Record<string,string>,key:string)=>value[key]??settingDefinition(key)?.defaultValue??null;
 for(const [secret,bindings] of Object.entries(credentialBindings))if(before[secret]&&expected[secret]&&!Object.hasOwn(updates,secret)&&bindings.some(key=>effective(before,key)!==effective(expected,key)))throw Error('服务地址或应用身份已改变；请同时清除或重新输入对应密钥，不能沿用旧服务凭据');
 const actual=parse(output),canonical=(value:Record<string,string>)=>JSON.stringify(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)));
 if(canonical(expected)!==canonical(actual))throw Error("现有配置包含无法安全编辑的多行值；请先在本机整理该值，其他参数未修改");
 return output;
}
export function settingsChanges(content:string,updates:Record<string,string|null>){const before=parse(content);return Object.entries(updates).map(([key,value])=>({key,label:settingDefinition(key)?.label??key,operation:value===null?"reset":"set",before:settingDefinition(key)?.type==="secret"?(before[key]?"configured":"absent"):before[key]??null,after:settingDefinition(key)?.type==="secret"?(value===null?"absent":"configured"):value,applyMode:"restart"}));}
