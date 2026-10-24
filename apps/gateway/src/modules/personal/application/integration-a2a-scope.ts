import {HostError,identifier,closedObject} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationA2APrincipal,IntegrationA2AClientScope} from '../ports/integration-a2a.js';

export function assertA2AClientScope(c:IntegrationA2AClientScope):void{
 closedObject(c,['clientId','credentialId','credentialRevision','credentialEpoch','connectionEpoch','resource','jkt']);
 identifier(c.clientId);identifier(c.credentialId);
 if(!Number.isSafeInteger(c.credentialRevision)||c.credentialRevision<1||typeof c.credentialEpoch!=='string'||!c.credentialEpoch||typeof c.connectionEpoch!=='string'||!c.connectionEpoch||typeof c.jkt!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(c.jkt))throw new HostError('AUTH_REVOKED');
 let u:URL;try{u=new URL(c.resource);}catch{throw new HostError('AUTH_REVOKED');}
 if(u.href!==c.resource||u.username||u.password||u.search||u.hash||u.pathname!=='/v3/a2a'||u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw new HostError('AUTH_REVOKED');
}
export function a2aScopeIdentity(p:IntegrationA2APrincipal){
 if(!p.actor.scope.device||p.actor.scope.service)throw new HostError('AUTH_REVOKED');assertA2AClientScope(p.client);
 return{nodeId:p.actor.ownerBoundary.nodeId,tenantId:p.actor.scope.tenant,actorId:p.actor.scope.actor,deviceId:p.actor.scope.device,connectionId:p.connectionId,workspace:structuredClone(p.workspace),client:structuredClone(p.client)};
}
export const a2aScopeDigest=(p:IntegrationA2APrincipal)=>integrationDigest(a2aScopeIdentity(p));
/** The caller's stable request key is namespaced once, before Original staging.
 * Native object IDs and the command payload are never rewritten. */
export function a2aOperationId(p:IntegrationA2APrincipal,kind:'message'|'extension'|'cancel',requestId:string){identifier(requestId);return 'a2a:'+integrationDigest([a2aScopeDigest(p),kind,requestId]).slice(7);}
