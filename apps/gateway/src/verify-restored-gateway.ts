import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import type {PersonalVaultStatus} from "@anyvia/contracts/types";
import type {RestoredIdentity} from "./restore-maintenance-journal.js";
import {desktopRequest,type DesktopTls} from "./desktop-tls.js";
async function smallJson(response:Response):Promise<unknown>{
 if(!response.ok||!response.body)throw Error("恢复实例尚未返回有效状态");const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
 try{while(true){const next=await reader.read();if(next.done)break;length+=next.value.byteLength;if(length>8192)throw Error("恢复实例状态超出安全读取上限");chunks.push(next.value);}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
 finally{try{await reader.cancel();}catch{/* A failed cancellation must not overwrite the bounded-read error. */}reader.releaseLock();}
}
/** Fresh local challenge plus actual authenticated locked/quarantined status.
 * No launch callback or UI flag can stand in for these production HTTP reads. */
export async function verifyRestoredGateway(origin:string,ownerToken:string,expected:RestoredIdentity,signal?:AbortSignal,tls?:DesktopTls):Promise<PersonalVaultStatus>{
 const url=new URL(origin);if(url.protocol!==(tls?"https:":"http:")||url.hostname!=="127.0.0.1"||url.username||url.password||url.pathname!=="/"||url.search||url.hash)throw Error("恢复核对只允许原本机loopback实例");
 const timeout=AbortSignal.timeout(5000),active=signal?AbortSignal.any([signal,timeout]):timeout,challenge=randomBytes(32).toString("hex");
 const proof=await smallJson(await desktopRequest(url.origin,tls,`/v1/local/identity?challenge=${challenge}`,{signal:active})) as {proof?:unknown};
 if(typeof proof?.proof!=="string"||! /^[a-f0-9]{64}$/u.test(proof.proof)||!timingSafeEqual(Buffer.from(proof.proof,"hex"),createHmac("sha256",ownerToken).update(`anyvia-desktop-v1:${challenge}`).digest()))throw Error("恢复实例身份未通过新凭据核对");
 const body=await smallJson(await desktopRequest(url.origin,tls,"/v3/owner/personal/vault",{signal:active,headers:{Authorization:`Bearer ${ownerToken}`,"Octoooo-Protocol-Version":"1.1.0"}})) as Partial<PersonalVaultStatus>;
 if(!body||typeof body!=="object"||body.state!=="locked"||body.initialized!==(expected.nodeId!==null)||body.nodeId!==expected.nodeId||body.ownerId!==expected.ownerId||body.restoreQuarantined!==(expected.nodeId!==null)||![body.authorityEpoch,body.vaultGeneration,body.restrictionSequence].every(value=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0)||body.authorityEpoch!<expected.authorityEpoch||body.vaultGeneration!<expected.vaultGeneration||body.restrictionSequence!<expected.restrictionSequence)throw Error("恢复实例的锁定、身份或隔离边界未通过核对");
 active.throwIfAborted();return body as PersonalVaultStatus;
}
