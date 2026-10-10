import {Ajv,type ValidateFunction} from 'ajv';
import {ClientError} from '../client-error.js';
import {codexStableHumanSchemas,codexStableHumanSchemaDigest} from './codex-human-stable-schemas.js';

export const codexStableHumanIdentity=Object.freeze({version:'0.162.1',schemaDigest:codexStableHumanSchemaDigest,binarySHA256:'dd13bdb162a184fa04039488b234a8258ef9b76f84e926c505d5742b19249a6a',capability:'user_input_only',experimentalApi:true} as const);
const ajv=new Ajv({strict:false,allErrors:false,validateFormats:true});
for(const name of ['int64','int32','uint64','uint32','uint16','uint'])ajv.addFormat(name,{type:'number',validate:(value:number)=>Number.isSafeInteger(value)&&(!name.startsWith('u')||value>=0)&&(name==='int32'?value>=-2147483648&&value<=2147483647:name==='uint32'?value<=4294967295:name==='uint16'?value<=65535:true)});
// 固定 schema 按需编译；未知名称仍拒绝，编译失败不进入缓存。
const validators=new Map<string,ValidateFunction>();
function validator(name:string){
 if(!Object.hasOwn(codexStableHumanSchemas,name))return undefined;
 let result=validators.get(name);
 if(!result){result=ajv.compile(codexStableHumanSchemas[name as keyof typeof codexStableHumanSchemas]);validators.set(name,result);}
 return result;
}
const notifications:Readonly<Record<string,string>>={
 'item/started':'ItemStartedNotification','item/completed':'ItemCompletedNotification',
 'turn/started':'TurnStartedNotification','turn/completed':'TurnCompletedNotification',
 'thread/closed':'ThreadClosedNotification','serverRequest/resolved':'ServerRequestResolvedNotification',
};
const responses:Readonly<Record<string,string>>={'thread/start':'ThreadStartResponse','thread/read':'ThreadReadResponse','thread/resume':'ThreadResumeResponse','thread/turns/list':'ThreadTurnsListResponse','turn/start':'TurnStartResponse','collaborationMode/list':'CollaborationModeListResponse'};
export function validateCodexStableSchema(name:string,value:unknown){const validate=validator(name);if(!validate||!validate(value))throw new ClientError('原生结构不匹配已锁定的 Codex 0.162.1 schema',422);}
/** Called before a state-bearing event is allowed to update the stable Human projection. */
export function validateCodexStableHumanFrame(frame:{id?:unknown;method?:string;params?:unknown}){
 if(frame.method==='item/tool/requestUserInput'&&frame.id!==undefined){validateCodexStableSchema('ToolRequestUserInputParams',frame.params);return;}
 if(frame.id===undefined&&frame.method&&notifications[frame.method])validateCodexStableSchema(notifications[frame.method]!,frame.params);
}
export function validateCodexStableHumanResponse(method:string,value:unknown){const name=responses[method];if(name)validateCodexStableSchema(name,value);}
export function assertCodexStableHumanHandshake(value:unknown){const agent=(value as {userAgent?:unknown}|null)?.userAgent;if(typeof agent!=='string'||!/^anyvia_control\/0\.162\.1(?:\s|$)/.test(agent))throw new ClientError('原生本人回应的实际版本与固定 profile 不符',409);}
