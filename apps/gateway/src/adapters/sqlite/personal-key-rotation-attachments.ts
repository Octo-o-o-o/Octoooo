import {createHash,randomBytes,randomUUID} from "node:crypto";
import type {PersonalAttachment} from "@anyvia/contracts/types";
import {rotationOpen,rotationSeal} from "./personal-key-rotation-crypto.js";
export type RotationAttachmentMetadata={info:PersonalAttachment;wrappedKey:string|null;binding:string|null;uploadBoundary?:unknown};
export type RotationAttachmentIdentity={nodeId:string;ownerId:string;spaceId:string;id:string;revision:number;blobId:string;keyId:string};
const CHUNK=1024*1024,FRAME_MAX=2*CHUNK,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const keyAAD=(identity:RotationAttachmentIdentity,binding:string)=>JSON.stringify(["attachment-key-v1",identity.nodeId,identity.ownerId,binding]);
export function rotationAttachmentChunkAAD(binding:string,index:number,size:number):string{
 if(!Number.isSafeInteger(size)||size<0||size>1024*CHUNK||!Number.isSafeInteger(index)||index<0||index>=Math.ceil(size/CHUNK))throw new Error("Invalid attachment chunk identity");
 return JSON.stringify(["attachment-chunk-v1",binding,index,size,Math.ceil(size/CHUNK),Math.min(CHUNK,Math.max(0,size-index*CHUNK))]);
}
function validate(identity:RotationAttachmentIdentity,metadata:RotationAttachmentMetadata):void{
 if(!uuid.test(identity.blobId)||identity.ownerId!=="owner"||metadata.info.id!==identity.id||metadata.info.spaceId!==identity.spaceId||metadata.info.revision!==identity.revision||metadata.info.state!=="ready"||!metadata.wrappedKey||!metadata.binding)throw new Error("Attachment rotation identity mismatch");
 const expected=[identity.nodeId,identity.ownerId,identity.spaceId,identity.id,identity.revision,identity.blobId];if(identity.keyId!=="vault-v1")expected.push(identity.keyId);
 if(metadata.binding!==JSON.stringify(expected)||!Number.isSafeInteger(metadata.info.byteLength)||metadata.info.byteLength<0||metadata.info.byteLength>1024*CHUNK||!metadata.info.sha256||!/^[a-f0-9]{64}$/.test(metadata.info.sha256))throw new Error("Attachment binding or size mismatch");
}
/** New immutable blob generation and independent DEK. Returned metadata contains only wrapped key bytes. */
export function prepareRotationAttachment(identity:RotationAttachmentIdentity,metadata:RotationAttachmentMetadata,oldRoot:Buffer,newRoot:Buffer,newKeyId:string):{identity:RotationAttachmentIdentity;metadata:RotationAttachmentMetadata}{
 validate(identity,metadata);if(newKeyId===identity.keyId||oldRoot.equals(newRoot))throw new Error("Attachment requires a new root generation");
 const original=rotationOpen(oldRoot,JSON.parse(metadata.wrappedKey!),keyAAD(identity,metadata.binding!),32),nextKey=randomBytes(32);
 try{if(original.length!==32||original.equals(nextKey))throw new Error("Invalid independent attachment DEK");const next={...identity,blobId:randomUUID(),keyId:newKeyId},binding=JSON.stringify([next.nodeId,next.ownerId,next.spaceId,next.id,next.revision,next.blobId,newKeyId]);return{identity:next,metadata:{...metadata,info:{...metadata.info},binding,wrappedKey:JSON.stringify(rotationSeal(newRoot,nextKey,keyAAD(next,binding)))}};}finally{original.fill(0);nextKey.fill(0);}
}
/** One bounded frame, authenticated against old binding/manifest and independently reopened under the new DEK. */
export function rekeyRotationAttachmentFrame(input:{oldIdentity:RotationAttachmentIdentity;oldMetadata:RotationAttachmentMetadata;newIdentity:RotationAttachmentIdentity;newMetadata:RotationAttachmentMetadata;oldRoot:Buffer;newRoot:Buffer;index:number;frame:Buffer;expectedCipherHash:string;expectedCipherBytes:number}):{frame:Buffer;sha256:string;byteLength:number}{
 const {oldIdentity,oldMetadata,newIdentity,newMetadata,oldRoot,newRoot,index,frame}=input;validate(oldIdentity,oldMetadata);validate(newIdentity,newMetadata);
 if(oldRoot.equals(newRoot)||oldIdentity.keyId===newIdentity.keyId||oldIdentity.blobId===newIdentity.blobId||oldIdentity.nodeId!==newIdentity.nodeId||oldIdentity.id!==newIdentity.id||oldIdentity.spaceId!==newIdentity.spaceId||oldIdentity.revision!==newIdentity.revision||oldMetadata.info.byteLength!==newMetadata.info.byteLength||oldMetadata.info.sha256!==newMetadata.info.sha256)throw new Error("Invalid attachment rekey boundary");
 if(frame.length!==input.expectedCipherBytes||frame.length>FRAME_MAX||hash(frame)!==input.expectedCipherHash)throw new Error("Original attachment ciphertext manifest mismatch");
 const oldKey=rotationOpen(oldRoot,JSON.parse(oldMetadata.wrappedKey!),keyAAD(oldIdentity,oldMetadata.binding!),32);let newKey:Buffer|undefined,clear:Buffer|undefined,verified:Buffer|undefined;
 try{newKey=rotationOpen(newRoot,JSON.parse(newMetadata.wrappedKey!),keyAAD(newIdentity,newMetadata.binding!),32);if(oldKey.equals(newKey))throw new Error("Attachment DEK was not rotated");clear=rotationOpen(oldKey,JSON.parse(frame.toString("utf8")),rotationAttachmentChunkAAD(oldMetadata.binding!,index,oldMetadata.info.byteLength),CHUNK);if(clear.length!==Math.min(CHUNK,oldMetadata.info.byteLength-index*CHUNK))throw new Error("Attachment clear chunk length mismatch");const aad=rotationAttachmentChunkAAD(newMetadata.binding!,index,newMetadata.info.byteLength),next=Buffer.from(JSON.stringify(rotationSeal(newKey,clear,aad)));verified=rotationOpen(newKey,JSON.parse(next.toString("utf8")),aad,CHUNK);if(!verified.equals(clear))throw new Error("New attachment frame verification failed");return{frame:next,sha256:hash(next),byteLength:next.length};}finally{oldKey.fill(0);newKey?.fill(0);clear?.fill(0);verified?.fill(0);}
}
