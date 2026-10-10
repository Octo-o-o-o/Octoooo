import {isAbsolute} from 'node:path';
import {readPrivateFileSync} from '../../private-fs.js';
export interface ControlledLinuxConfiguration {root:string;codex:string;bridge:string;hostId:string}
/** Explicit private operator file only. It selects paths, never claims a
 * capability, version, sandbox result, account, or binary/schema hash. The
 * launcher independently pins actual files and rejects other platforms. */
export function parseControlledLinuxConfiguration(path:string|undefined):ControlledLinuxConfiguration|undefined{
 if(!path)return undefined;if(process.platform!=='linux'||process.arch!=='x64'||!isAbsolute(path))throw Error('Controlled Codex requires a private Linux x64 host configuration');
 const raw=readPrivateFileSync(path);if(Buffer.byteLength(raw)>16384)throw Error('Controlled host configuration too large');
 const value:unknown=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='bridge,codex,hostId,root')throw Error('Controlled host configuration fields invalid');
 const v=value as Record<string,unknown>;for(const key of ['root','codex','bridge'])if(typeof v[key]!=='string'||!isAbsolute(v[key]))throw Error('Controlled host path must be absolute');
 if(typeof v.hostId!=='string'||!v.hostId||v.hostId.length>200)throw Error('Controlled host identity invalid');return v as unknown as ControlledLinuxConfiguration;
}
