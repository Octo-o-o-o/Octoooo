import {isAbsolute} from "node:path";
import {readPrivateFileSync} from "../private-fs.js";
export interface OwnedOpenCodeProfile {root:string;executable:string;hostId:string;maxRuntimes?:number}
/** A private installed profile, not an untrusted endpoint or a sandbox attestation. */
export function parseOwnedOpenCodeProfile(path:string|undefined):OwnedOpenCodeProfile|undefined {
 if(path===undefined)return undefined;
 if(!isAbsolute(path)||path.includes("\0"))throw Error("OpenCode profile path must be absolute");
 const raw=readPrivateFileSync(path);if(Buffer.byteLength(raw)>16384)throw Error("OpenCode profile too large");
 const value:unknown=JSON.parse(raw);if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid OpenCode profile");
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>!["root","executable","hostId","maxRuntimes"].includes(k)))throw Error("Unknown OpenCode profile field");
 for(const key of ["root","executable"])if(typeof v[key]!=="string"||!isAbsolute(v[key])||v[key].includes("\0"))throw Error("OpenCode profile needs absolute paths");
 if(typeof v.hostId!=="string"||! /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v.hostId))throw Error("OpenCode host identity invalid");
 if(v.maxRuntimes!==undefined&&(!Number.isSafeInteger(v.maxRuntimes)||(v.maxRuntimes as number)<1||(v.maxRuntimes as number)>8))throw Error("OpenCode capacity invalid");
 return structuredClone(v) as unknown as OwnedOpenCodeProfile;
}
