/** A typed subject in the existing DataAccess ledger, never a separate permission. */
export interface DataAttachmentSubject {
 id:string;revision:number;sha256:string;byteLength:number;mimeType:"image/jpeg"|"image/png"|"audio/wav";
}
export interface DataAttachmentAuthority {
 usesDatabase(db:unknown):boolean;
 /** Authenticated current AEAD identity only; must not download or invoke any processor. */
 current(spaceId:string,subject:DataAttachmentSubject):DataAttachmentSubject;
}
export function validateAttachmentSubjects(value:unknown):asserts value is DataAttachmentSubject[]{
 if(!Array.isArray(value)||value.length<1||value.length>8)throw Error("invalid_attachment_subjects");
 const ids=new Set<string>();let total=0;
 for(const subject of value){
  if(!subject||Object.getPrototypeOf(subject)!==Object.prototype||Object.keys(subject).sort().join(',')!=="byteLength,id,mimeType,revision,sha256"||typeof subject.id!=="string"||!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(subject.id)||ids.has(subject.id)||!Number.isSafeInteger(subject.revision)||subject.revision<1||typeof subject.sha256!=="string"||!/^[a-f0-9]{64}$/.test(subject.sha256)||!Number.isSafeInteger(subject.byteLength)||subject.byteLength<1||subject.byteLength>16*1024*1024||!["image/jpeg","image/png","audio/wav"].includes(subject.mimeType))throw Error("invalid_attachment_subject");
  ids.add(subject.id);total+=subject.byteLength;
 }
 if(total>32*1024*1024)throw Error("attachment_subjects_over_budget");
}
