import {Ajv2020} from 'ajv/dist/2020.js';
import type {ValidateFunction} from 'ajv';
import contract from './opencode-contract.json' with {type:'json'};
export type Operation=keyof typeof contract.operations;
const ajv=new Ajv2020({strict:false,allErrors:false,validateFormats:false,coerceTypes:false,useDefaults:false,removeAdditional:false});
const cache=new Map<string,ValidateFunction>();
type Descriptor={path:string;method:string;parameters:Array<{name:string;in:string;required?:boolean;schema:unknown}>;body:unknown;responses:Record<string,unknown>};
function validate(key:string,schema:unknown,value:unknown){let check=cache.get(key);if(!check){const document=JSON.parse(JSON.stringify({$defs:contract.definitions,...schema as object}).replaceAll('#/components/schemas/','#/$defs/'));check=ajv.compile(document);cache.set(key,check);}if(!check(value))throw Error('OpenCode response or request violates locked '+key);}
export function operationRequest(name:Operation,parameters:Record<string,string|number>,body?:unknown){const descriptor=contract.operations[name] as Descriptor;if(!descriptor)throw Error('Unsupported OpenCode operation');let path=descriptor.path;const query=new URLSearchParams();
 for(const key of Object.keys(parameters))if(!descriptor.parameters.some(p=>p.name===key))throw Error('Unexpected OpenCode parameter');
 for(const parameter of descriptor.parameters){const value=parameters[parameter.name];if(value===undefined){if(parameter.required)throw Error('Missing OpenCode parameter');continue;}validate(name+':'+parameter.name,parameter.schema,value);if(typeof value==='string'&&(value.length>2048||/[\r\n\0]/.test(value)))throw Error('Unbounded OpenCode parameter');if(parameter.in==='path'){if(typeof value!=='string'||! /^[a-zA-Z0-9_-]{1,200}$/.test(value))throw Error('Invalid stable native identity');path=path.replace('{'+parameter.name+'}',encodeURIComponent(value));}else if(parameter.in==='query')query.set(parameter.name,String(value));else throw Error('Unsupported parameter location');}
 if(descriptor.body===null){if(body!==undefined)throw Error('Unexpected OpenCode body');}else validate(name+':body',descriptor.body,body);
 const serialized=body===undefined?undefined:JSON.stringify(body);if(serialized&&Buffer.byteLength(serialized)>65536)throw Error('OpenCode request body exceeds bound');
 return Object.freeze({operation:name,method:descriptor.method,path:path+(query.size?'?'+query:''),body:serialized});
}
export function operationResponse(name:Operation,status:number,value:unknown){const responses=(contract.operations[name] as Descriptor).responses;if(!Object.hasOwn(responses,String(status)))throw Error('Unexpected OpenCode HTTP status');const schema=responses[String(status)];if(schema===null){if(value!==null)throw Error('Unexpected body for empty OpenCode response');}else validate(name+':'+status,schema,value);return {ok:status>=200&&status<300,value};}
export const opencodeContractIdentity=Object.freeze({version:contract.version,schemaSHA256:contract.sourceSchemaSHA256});

export function validateOpenCodeNative(name:keyof typeof contract.streams,value:unknown):void {if(Buffer.byteLength(JSON.stringify(value))>262144)throw Error("Native OpenCode context exceeds bound");validate("native:"+name,contract.streams[name],value);}
