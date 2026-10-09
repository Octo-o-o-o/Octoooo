import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, scrypt } from "node:crypto";

export type RotationSealed = { algorithm: "A256GCM"; nonce: string; ciphertext: string; tag: string };
export type RotationIdentity = { nodeId: string; ownerId: string; id: string; kind: string; spaceId: string; revision: number };
export type RotationEnvelope = { version: 1 | 2; keyId: string; wrappedKey: RotationSealed; payload: RotationSealed };
export const rotationLegacyKeyId = "vault-v1";
export function newRotationKeyId(): string { return `vault-${randomUUID()}`; }
function exact(value: Record<string,unknown>, fields: string[]): boolean { return Object.keys(value).sort().join() === fields.sort().join(); }
function object(value: unknown): value is Record<string,unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function base64(value: unknown, maximum: number, length?: number): Buffer {
  if (typeof value !== "string" || value.length > Math.ceil(maximum / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("Invalid encrypted field");
  const bytes=Buffer.from(value,"base64");if(bytes.length>maximum||(length!==undefined&&bytes.length!==length)||bytes.toString("base64")!==value){bytes.fill(0);throw new Error("Invalid encrypted field length");}return bytes;
}
function validKeyId(value:string):boolean{return value===rotationLegacyKeyId||/^vault-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);}
function key(key:Buffer):void { if(key.length!==32)throw new Error("Invalid rotation key length"); }
export function rotationAAD(identity:RotationIdentity,version:1|2,keyId:string):string {
  if(!validKeyId(keyId)||!Number.isSafeInteger(identity.revision)||identity.revision<1||Object.values(identity).some(value=>typeof value==="string"&&(!value||value.length>200)))throw new Error("Invalid rotation object identity");
  if(version===1){if(keyId!==rotationLegacyKeyId||identity.ownerId!=="owner")throw new Error("Invalid legacy key identity");return JSON.stringify(["anyvia-personal-v1",identity.nodeId,identity.ownerId,identity.kind,identity.id,identity.spaceId,identity.revision]);}
  return JSON.stringify(["anyvia-personal-v2",identity.nodeId,identity.ownerId,identity.kind,identity.id,identity.spaceId,identity.revision,keyId]);
}
export function rotationSeal(secret:Buffer,clear:Buffer,aad:string):RotationSealed {
  key(secret);const nonce=randomBytes(12),cipher=createCipheriv("aes-256-gcm",secret,nonce);cipher.setAAD(Buffer.from(aad));
  const encrypted=Buffer.concat([cipher.update(clear),cipher.final()]);return{algorithm:"A256GCM",nonce:nonce.toString("base64"),ciphertext:encrypted.toString("base64"),tag:cipher.getAuthTag().toString("base64")};
}
export function rotationOpen(secret:Buffer,value:unknown,aad:string,maximum=2*1024*1024):Buffer {
  key(secret);if(!object(value)||!exact(value,["algorithm","nonce","ciphertext","tag"])||value.algorithm!=="A256GCM")throw new Error("Invalid sealed rotation object");
  const nonce=base64(value.nonce,12,12),tag=base64(value.tag,16,16),ciphertext=base64(value.ciphertext,maximum);let partial:Buffer|undefined;
  try{const decipher=createDecipheriv("aes-256-gcm",secret,nonce);decipher.setAAD(Buffer.from(aad));decipher.setAuthTag(tag);partial=decipher.update(ciphertext);const final=decipher.final();return Buffer.concat([partial,final]);}finally{partial?.fill(0);nonce.fill(0);tag.fill(0);ciphertext.fill(0);}
}
export function parseRotationEnvelope(serialized:string):RotationEnvelope {
  if(Buffer.byteLength(serialized)>4*1024*1024)throw new Error("Encrypted object exceeds rotation bound");const value:unknown=JSON.parse(serialized);
  if(!object(value)||!exact(value,["version","keyId","wrappedKey","payload"])||(value.version!==1&&value.version!==2)||typeof value.keyId!=="string"||!validKeyId(value.keyId)||(value.version===1&&value.keyId!==rotationLegacyKeyId)||(value.version===2&&value.keyId===rotationLegacyKeyId))throw new Error("Unsupported rotation envelope");
  return value as RotationEnvelope;
}
export function openRotationEnvelope(serialized:string,root:Buffer,expectedKeyId:string,identity:RotationIdentity):Buffer {
  const envelope=parseRotationEnvelope(serialized);if(envelope.keyId!==expectedKeyId)throw new Error("Encrypted object key generation mismatch");const aad=rotationAAD(identity,envelope.version,envelope.keyId),dek=rotationOpen(root,envelope.wrappedKey,aad+":key",32);
  try{key(dek);return rotationOpen(dek,envelope.payload,aad);}finally{dek.fill(0);}
}
export function sealRotationEnvelope(clear:Buffer,root:Buffer,keyId:string,identity:RotationIdentity):string {
  if(keyId===rotationLegacyKeyId)throw new Error("New rotation generation cannot use legacy keyId");const aad=rotationAAD(identity,2,keyId),dek=randomBytes(32);
  try{return JSON.stringify({version:2,keyId,wrappedKey:rotationSeal(root,dek,aad+":key"),payload:rotationSeal(dek,clear,aad)} satisfies RotationEnvelope);}finally{dek.fill(0);}
}
/** Replaces both root wrapping and per-object DEK. No plaintext or unkeyed body digest in the journal. */
export function rekeyRotationEnvelope(serialized:string,oldRoot:Buffer,oldKeyId:string,newRoot:Buffer,newKeyId:string,identity:RotationIdentity):{envelope:string;sourceCipherSHA256:string;verificationTag:string} {
  if(oldKeyId===newKeyId||oldRoot.equals(newRoot))throw new Error("Full rotation requires independent new root generation");const clear=openRotationEnvelope(serialized,oldRoot,oldKeyId,oldKeyId===rotationLegacyKeyId?{...identity,ownerId:"owner"}:identity);
  try{return{envelope:sealRotationEnvelope(clear,newRoot,newKeyId,identity),sourceCipherSHA256:createHash("sha256").update(serialized).digest("hex"),verificationTag:createHmac("sha256",newRoot).update(rotationAAD(identity,2,newKeyId)).update(clear).digest("hex")};}finally{clear.fill(0);}
}
export async function deriveRotationRecoveryKey(phrase:string,salt:string):Promise<Buffer> {
  const bytes=Buffer.from(phrase,"utf8");if(bytes.length<12||bytes.length>1024){bytes.fill(0);throw new Error("Recovery phrase must contain 12–1024 bytes");}const saltBytes=base64(salt,32,32);
  try{return await new Promise<Buffer>((resolve,reject)=>scrypt(bytes,saltBytes,32,{N:32768,r:8,p:1,maxmem:64*1024*1024},(error,value)=>error?reject(error):resolve(value)));}finally{bytes.fill(0);saltBytes.fill(0);}
}
