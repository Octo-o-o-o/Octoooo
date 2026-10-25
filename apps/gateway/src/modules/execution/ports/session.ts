/** The original durable device/session identity shared by OIDC and Passkey. */
export interface AuthenticatedSession {tenant:string;actor:string;device:string;csrf:string;strongAuthAt:number;sessionId:string;sessionGeneration?:string}
