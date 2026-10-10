import {createHash} from 'node:crypto';
import {isAbsolute} from 'node:path';
import {readPrivateFileSync} from '../private-fs.js';
import {compileOpenCodeModelTarget,type OpenCodeModelTarget} from '../modules/shared/opencode-model-target.js';
export interface SaydoModelConfiguration {target:OpenCodeModelTarget;credentialFile:string}
const digest=(v:string)=>createHash('sha256').update(v).digest('hex');
export function saydoModelCredential(config:SaydoModelConfiguration){const value=readPrivateFileSync(config.credentialFile).trim();if(value.length<8||value.length>8192||/[\r\n]/.test(value)||digest(value)!==config.target.credentialReferenceDigest)throw Error('SayDo model credential changed or invalid');return value;}
/** Only private deployment files may define a model destination and credential. */
export function parseSaydoModelConfiguration(path:string|undefined):SaydoModelConfiguration|undefined {
 if(path===undefined)return undefined;
 if(!isAbsolute(path)||path.includes('\0'))throw Error('SayDo model config path must be absolute');
 const raw=readPrivateFileSync(path);if(Buffer.byteLength(raw)>16384)throw Error('SayDo model config too large');
 const value:unknown=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))throw Error('SayDo model config invalid');const v=value as Record<string,unknown>;
 if(Object.keys(v).sort().join()!=='credentialFile,maxCostMicros,maxOutputTokens,recipientId'||typeof v.credentialFile!=='string'||!isAbsolute(v.credentialFile)||v.credentialFile.includes('\0')||typeof v.recipientId!=='string'||!/^saydo-b1-model:[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,100}$/.test(v.recipientId)||!Number.isSafeInteger(v.maxCostMicros)||!Number.isSafeInteger(v.maxOutputTokens)||Number(v.maxOutputTokens)>4096)throw Error('SayDo model config fields invalid');
 const credential=readPrivateFileSync(v.credentialFile).trim();if(credential.length<8||credential.length>8192||/[\r\n]/.test(credential))throw Error('SayDo model credential invalid');
 const target=compileOpenCodeModelTarget({recipientId:v.recipientId,credentialReferenceDigest:digest(credential),maxOutputTokens:Number(v.maxOutputTokens),maxCostMicros:Number(v.maxCostMicros)},Date.now());return {target,credentialFile:v.credentialFile};
}
