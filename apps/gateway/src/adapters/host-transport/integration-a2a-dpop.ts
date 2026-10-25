import {createHash,createPublicKey,verify} from 'node:crypto';
import {HostError,parseHostBytes} from '@anyvia/contracts/host';

export type A2ADpopPublicKey={kty:'EC';crv:'P-256';x:string;y:string};
export interface A2ADpopClaims {jti:string;htm:string;htu:string;iat:number;ath:string;nonce?:string}
export class A2ADpopNonceRequired extends Error {constructor(readonly nonce:string){super('use_dpop_nonce');}}
const fail=():never=>{throw new HostError('AUTH_REVOKED');};
const sha=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('base64url');
function decode(value:string,maximum:number):Buffer{
 if(!value||value.length>maximum||!/^[A-Za-z0-9_-]+$/.test(value))fail();
 const bytes=Buffer.from(value,'base64url');if(bytes.toString('base64url')!==value)fail();return bytes;
}
function object(value:unknown,keys:string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))fail();return value as Record<string,unknown>;
}
/** Deployment profile: ES256 and a public P-256 JWK. Private JWK fields and
 * certificate/header supplied keys are never accepted. RFC 7638 member order
 * below is explicit and separate from Anyvia's wire digest encoding. */
export function a2aDpopJkt(input:unknown):string{
 const key=object(input,['kty','crv','x','y']);
 if(key.kty!=='EC'||key.crv!=='P-256'||typeof key.x!=='string'||typeof key.y!=='string'||decode(key.x,43).length!==32||decode(key.y,43).length!==32)fail();
 try{createPublicKey({key:key as unknown as A2ADpopPublicKey,format:'jwk'});}catch{fail();}
 return sha(JSON.stringify({crv:'P-256',kty:'EC',x:key.x,y:key.y}));
}
/** Cryptographic verification ONLY. The caller MUST check the current bound
 * credential and consume a durable original nonce/jti fence before use. It
 * MUST independently authorize the actual result digest and Source graph at
 * the final writer. DPoP does not sign request or response bodies. */
export function verifyA2ADpop(input:{proof:string;token:string;jkt:string;method:string;resource:string;now:number}):A2ADpopClaims{
 try{
  if(input.proof.length>8192||!Number.isSafeInteger(input.now)||input.now<0)fail();
  const pieces=input.proof.split('.');if(pieces.length!==3)fail();
  const header=object(parseHostBytes(decode(pieces[0]!,2048)),['typ','alg','jwk']);
  if(header.typ!=='dpop+jwt'||header.alg!=='ES256'||a2aDpopJkt(header.jwk)!==input.jkt)fail();
  const signature=decode(pieces[2]!,86);if(signature.length!==64)fail();
  const key=createPublicKey({key:header.jwk as A2ADpopPublicKey,format:'jwk'});
  if(!verify('sha256',Buffer.from(pieces[0]+'.'+pieces[1]),{key,dsaEncoding:'ieee-p1363'},signature))fail();
  const claims=object(parseHostBytes(decode(pieces[1]!,4096)),['jti','htm','htu','iat','ath','nonce']);
  if(typeof claims.jti!=='string'||!claims.jti||Buffer.byteLength(claims.jti)>128||claims.htm!==input.method||claims.htu!==input.resource||!Number.isSafeInteger(claims.iat)||typeof claims.iat!=='number'||claims.iat*1000>input.now+5000||claims.iat*1000<input.now-30000||claims.ath!==sha(input.token)||claims.nonce!==undefined&&(typeof claims.nonce!=='string'||!claims.nonce||claims.nonce.length>256))fail();
  const resource=new URL(input.resource);if(resource.username||resource.password||resource.search||resource.hash||resource.href!==input.resource)fail();
  return claims as unknown as A2ADpopClaims;
 }catch{throw new HostError('AUTH_REVOKED');}
}
