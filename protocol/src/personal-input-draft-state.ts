import type {PersonalInputDraft,PersonalInputScope,PersonalInputRouteIntent} from "./personal-input-draft.js";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const bytes=(s:string)=>new TextEncoder().encode(s).byteLength;
function reject(message:string):never {throw new Error(`personal_input_${message}`);}
function same(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
/** Local presentation checks, never the server's authorization or compiler validation. */
export function validatePersonalInputDraft(draft:PersonalInputDraft):void {
 if(draft.version!==1||!uuid.test(draft.id)||!uuid.test(draft.origin.installationId)||!Number.isSafeInteger(draft.revision)||draft.revision<1||draft.revision>=Number.MAX_SAFE_INTEGER||!Number.isSafeInteger(draft.createdAt)||!Number.isSafeInteger(draft.updatedAt)||draft.updatedAt<draft.createdAt)reject("identity_invalid");
 if(!Array.isArray(draft.parts)||draft.parts.length>16||new Set(draft.parts.map(p=>p.id)).size!==draft.parts.length)reject("parts_invalid");
 let total=0;
 for(const part of draft.parts){
  if(!uuid.test(part.id))reject("part_identity_invalid");
  if(part.kind==="text"){total+=bytes(part.text);if(bytes(part.text)>65536)reject("text_too_large");continue;}
  if(part.kind!=="image"&&part.kind!=="audio")reject("part_kind_invalid");
  const blob=part.blob;
  if(!uuid.test(blob.localPartId)||! /^[a-f0-9]{64}$/.test(blob.sha256)||!Number.isSafeInteger(blob.byteLength)||blob.byteLength<1||blob.byteLength>32*1024*1024)reject("blob_invalid");
  total+=blob.byteLength;
  if(blob.uploaded&&(!uuid.test(blob.uploaded.attachmentId)||blob.uploaded.sha256!==blob.sha256||blob.uploaded.nodeId!==draft.scope?.nodeId||blob.uploaded.spaceId!==draft.scope?.spaceId))reject("attachment_scope_changed");
  if(part.kind==="image"&&(!uuid.test(part.previewPartId)||part.metadataPolicy!=="strip_location"||!["image/jpeg","image/png","image/webp"].includes(blob.mime)))reject("image_invalid");
  if(part.kind==="audio"){
   if(!["audio/wav","audio/mp4","audio/mpeg","audio/webm","audio/ogg"].includes(blob.mime))reject("audio_invalid");
   const t=part.transcription;
   if(t.state==="final"&&(typeof t.text!=="string"||bytes(t.text)>65536||t.sourceSha256!==blob.sha256||!["on_device","remote"].includes(t.processor??"")||(t.processor==="remote"&&!uuid.test(t.processorReadGrantId??""))))reject("transcription_unbound");
  }
 }
 if(total>64*1024*1024)reject("draft_too_large");
 if(draft.scope&&(draft.scope.nodeId!==draft.scope.expected.nodeId||! /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(draft.scope.spaceId)||!Number.isSafeInteger(draft.scope.deviceGeneration)||draft.scope.deviceGeneration<0||!draft.scope.deviceBindingId))reject("scope_invalid");
 if(draft.state==="accepted"&&!draft.receipt)reject("receipt_missing");
 if(draft.receipt&&(!uuid.test(draft.receipt.dispatchId)||!Number.isSafeInteger(draft.receipt.observedAt)))reject("receipt_invalid");
}
/** Editing never silently retargets an unknown/accepted operation or substitutes a fresh authorization scope. */
export function editPersonalInputDraft(draft:PersonalInputDraft,revision:number,parts:PersonalInputDraft["parts"],at:number):PersonalInputDraft {
 validatePersonalInputDraft(draft);
 if(draft.revision!==revision||!["editing","ready","preparing"].includes(draft.state)||draft.receipt)reject("edit_conflict");
 if(!Number.isSafeInteger(at)||at<draft.updatedAt||draft.revision>=Number.MAX_SAFE_INTEGER)reject("clock_or_revision_invalid");
 const next:PersonalInputDraft={...structuredClone(draft),parts:structuredClone(parts),revision:revision+1,updatedAt:at,state:"editing"};validatePersonalInputDraft(next);return next;
}
export function beginPersonalInputSubmission(draft:PersonalInputDraft,currentScope:PersonalInputScope,route:PersonalInputRouteIntent):PersonalInputDraft {
 validatePersonalInputDraft(draft);
 if(draft.state!=="ready"||draft.receipt||!draft.scope||!same(draft.scope,currentScope)||!same(draft.route,route)||!route.hostId||!route.connectionId)reject("submission_scope_changed");
 if(!draft.parts.length||draft.parts.every(p=>p.kind==="text"&&!p.text.trim()))reject("empty");
 for(const part of draft.parts){if(part.kind==="image"&&(!part.prepared||!part.blob.uploaded))reject("image_not_ready");if(part.kind==="audio"&&part.transcription.state!=="final")reject("transcription_not_ready");}
 // This state change produces no token or server permission. The API must revalidate real prepared media and grant.
 return {...structuredClone(draft),revision:draft.revision+1,state:"submitting"};
}
export function markPersonalInputOutcome(draft:PersonalInputDraft,result:{state:"unknown"}|{state:"accepted";receipt:NonNullable<PersonalInputDraft["receipt"]>}):PersonalInputDraft {
 validatePersonalInputDraft(draft);
 if(draft.state!=="submitting"&&draft.state!=="unknown")reject("outcome_state_invalid");
 const next:PersonalInputDraft={...structuredClone(draft),revision:draft.revision+1,state:result.state,receipt:result.state==="accepted"?structuredClone(result.receipt):null};validatePersonalInputDraft(next);return next;
}
/** Process death while a request was in flight never turns it back into an editable retry. */
export function recoverPersonalInputDraft(draft:PersonalInputDraft):PersonalInputDraft {
 validatePersonalInputDraft(draft);return {...structuredClone(draft),revision:draft.state==="submitting"?draft.revision+1:draft.revision,state:draft.state==="submitting"?"unknown":draft.state};
}
