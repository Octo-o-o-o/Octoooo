/** Created only by the owned native compiler. It refines the same DataAccess participant, never a second permit. */
export interface ProviderMediaDispatchBinding {
 kind:'provider_media_v1';contextId:string;recipientId:string;instanceEpoch:string;
 nativePayloadDigest:string;attachmentDigest:string;
}
export type PersonalDataDispatchBinding={contextId:string;kind?:never}|ProviderMediaDispatchBinding;
