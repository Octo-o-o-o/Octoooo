import {isAbsolute} from "node:path";
import {readPrivateFileSync} from "../private-fs.js";
export interface OpenClawConnectionProfile {url:string;token:string;bindingKey:string;hostId:string}
/** Installed private configuration only; no credential or arbitrary endpoint from Owner HTTP. */
export function parseOpenClawConnectionProfile(path:string|undefined):OpenClawConnectionProfile|undefined {
 if(path===undefined)return undefined;
 if(!isAbsolute(path)||path.includes("\0"))throw Error("OpenClaw profile path must be absolute");
 const raw=readPrivateFileSync(path);if(Buffer.byteLength(raw)>16384)throw Error("OpenClaw profile too large");
 const value:unknown=JSON.parse(raw);if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid OpenClaw profile");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).sort().join(',')!=="bindingKey,hostId,token,url")throw Error("Unexpected OpenClaw profile fields");
 if(typeof v.bindingKey!=="string"||!/^[a-f0-9]{64}$/.test(v.bindingKey))throw Error("OpenClaw profile requires private random 32-byte binding key");
 if(typeof v.hostId!=="string"||! /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v.hostId))throw Error("Invalid OpenClaw host identity");
 if(typeof v.token!=="string"||!v.token||Buffer.byteLength(v.token)>4096||/[\r\n\0]/.test(v.token)||typeof v.url!=="string"||v.url.length>2048)throw Error("Invalid OpenClaw endpoint or authentication");
 const u=new URL(v.url);if(u.username||u.password||u.search||u.hash||u.pathname!=="/"||!['ws:','wss:'].includes(u.protocol)||u.protocol==='ws:'&&!['127.0.0.1','[::1]'].includes(u.hostname))throw Error("OpenClaw requires TLS or literal loopback");
 return structuredClone(v) as unknown as OpenClawConnectionProfile;
}
