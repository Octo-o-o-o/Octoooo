import {Ajv,type ValidateFunction} from "ajv";
import {ClientError} from "../client-error.js";
import {codexLifecycleSchemas} from "./codex-lifecycle-schemas.js";
const ajv=new Ajv({strict:false,allErrors:false,validateFormats:true});
ajv.addFormat("int64",{type:"number",validate:(value:number)=>Number.isSafeInteger(value)});
ajv.addFormat("uint64",{type:"number",validate:(value:number)=>Number.isSafeInteger(value)&&value>=0});
ajv.addFormat("uint32",{type:"number",validate:(value:number)=>Number.isInteger(value)&&value>=0&&value<=4294967295});
ajv.addFormat("int32",{type:"number",validate:(value:number)=>Number.isInteger(value)&&value>=-2147483648&&value<=2147483647});

ajv.addFormat("uint16",{type:"number",validate:(value:number)=>Number.isInteger(value)&&value>=0&&value<=65535});
ajv.addFormat("uint",{type:"number",validate:(value:number)=>Number.isSafeInteger(value)&&value>=0});

// 仅在首次使用该固定协议方法时编译；缓存不接受远端提供的 schema。
const validators=new Map<string,ValidateFunction>();
function validator(method:string){
 if(!Object.hasOwn(codexLifecycleSchemas,method))return undefined;
 let result=validators.get(method);
 if(!result){result=ajv.compile(codexLifecycleSchemas[method as keyof typeof codexLifecycleSchemas]);validators.set(method,result);}
 return result;
}
/** Version-specific response contract; never accepts a malformed response as capability evidence. */
export function validateCodexLifecycleResponse(method:string,value:unknown):void{
 const validate=validator(method);if(validate&&!validate(value))throw new ClientError("Codex response does not match pinned lifecycle schema",422);
}
