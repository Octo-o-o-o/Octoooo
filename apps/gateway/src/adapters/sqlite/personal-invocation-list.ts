import type Database from "better-sqlite3";
import {timingSafeEqual} from "node:crypto";
import type {PersonalVault} from "./personal-vault.js";
import {ClientError} from "../../modules/shared/client-error.js";
import type {PersonalInvocationList} from "@anyvia/contracts/types";
/** Read-only recovery index. Listing never prepares a runtime, renews a preview or resends work. */
export function listPersonalInvocations(db:Database.Database,vault:PersonalVault,table:"personal_opencode_invocations"|"personal_openclaw_invocations"|"personal_acp_invocations",spaceId:string,connectionId:string,read:(id:string)=>PersonalInvocationList["invocations"][number],limit=20,cursor?:string,connectionScope?:string):PersonalInvocationList {
 if(!Number.isSafeInteger(limit)||limit<1||limit>50||typeof connectionId!=="string"||!connectionId||connectionId.length>128)throw new ClientError("Invocation list invalid",400);
 return vault.withObservedTime(()=>db.transaction(()=>{
  const status=vault.attachmentScope(spaceId),scope=JSON.stringify([table,status.nodeId,spaceId,connectionId,status.authorityEpoch,status.vaultGeneration,status.restrictionSequence,...(connectionScope?[connectionScope]:[])]);let after="";
  if(cursor!==undefined){if(typeof cursor!=="string"||cursor.length>2048||! /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor))throw new ClientError("Invocation cursor invalid",409);const [encoded,signature]=cursor.split(".") as [string,string];if(!timingSafeEqual(Buffer.from(vault.attachmentCursor(encoded),"hex"),Buffer.from(signature,"hex")))throw new ClientError("Invocation cursor invalid",409);let value:unknown;try{value=JSON.parse(Buffer.from(encoded,"base64url").toString());}catch{throw new ClientError("Invocation cursor invalid",409);}if(!Array.isArray(value)||value.length!==2||value[0]!==scope||typeof value[1]!=="string"||! /^[a-f0-9-]{36}$/.test(value[1]))throw new ClientError("Invocation cursor expired",409);after=value[1];}
  const rows=db.prepare(`SELECT id FROM ${table} WHERE space_id=? AND connection_id=? AND erased=0 AND id>? ORDER BY id LIMIT ?`).all(spaceId,connectionId,after,limit+1) as Array<{id:string}>;
  const invocations=rows.slice(0,limit).map(row=>read(row.id));let nextCursor:string|null=null;
  if(rows.length>limit){const encoded=Buffer.from(JSON.stringify([scope,rows[limit-1]!.id])).toString("base64url");nextCursor=encoded+"."+vault.attachmentCursor(encoded);}
  return {kind:"list" as const,invocations,nextCursor};
 })());
}
