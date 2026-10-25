import {randomUUID} from 'node:crypto';
import type {IncomingMessage} from 'node:http';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalIntegrationA2ACredentials} from '../adapters/sqlite/personal-integration-a2a-credentials.js';
import type {IntegrationA2APrincipal} from '../modules/personal/ports/integration-a2a.js';
import type {A2AHttpAuthority} from './personal-a2a-http.js';

/** Original credential admission for the actual HTTP resource. This grants no
 * right to disclose cached task/result bodies; Native/Source final writers are
 * a separate required part of production composition. */
export class PersonalA2AHttpAuthority implements A2AHttpAuthority {
 private readonly resource:URL;
 constructor(private readonly credentials:Pick<PersonalIntegrationA2ACredentials,'authenticate'|'assertCurrent'|'endpoint'>,private readonly lifecycle:{assertCurrent():void}){
  this.resource=new URL(credentials.endpoint);
 }
 async authenticate(request:IncomingMessage):Promise<IntegrationA2APrincipal>{
  this.lifecycle.assertCurrent();
  const counts=new Map<string,number>();
  for(let i=0;i<request.rawHeaders.length;i+=2){const name=request.rawHeaders[i]!.toLowerCase();counts.set(name,(counts.get(name)??0)+1);}
  const authorization=request.headers.authorization,proof=request.headers.dpop;
  if(['authorization','dpop','host'].some(name=>counts.get(name)!==1)||typeof authorization!=='string'||typeof proof!=='string'||!authorization.startsWith('DPoP ')||request.headers.host!==this.resource.host)throw new HostError('AUTH_REVOKED');
  const url=new URL(request.url??'/',this.resource.origin),method=request.method;
  if(url.origin!==this.resource.origin||url.search||url.hash||url.username||url.password||!(method==='POST'&&url.href===this.resource.href||method==='GET'&&url.href===new URL('/.well-known/agent-card.json',this.resource).href))throw new HostError('AUTH_REVOKED');
  // Forwarded/Host headers cannot choose the URI committed by the proof.
  const principal=await this.credentials.authenticate(authorization,randomUUID(),proof,method,url.href);
  this.current(principal);return principal;
 }
 private current(principal:IntegrationA2APrincipal):void{
  this.lifecycle.assertCurrent();const c=this.credentials.assertCurrent(principal.actor);
  const binding={clientId:c.clientId,credentialId:c.id,credentialRevision:c.revision,credentialEpoch:c.credentialEpoch,connectionEpoch:c.connectionEpoch,resource:c.endpoint,jkt:c.jkt};
  if(principal.connectionId!==c.connectionId||integrationDigest(principal.workspace)!==integrationDigest(c.workspace)||integrationDigest(principal.operations)!==integrationDigest(c.operations)||integrationDigest(principal.client)!==integrationDigest(binding))throw new HostError('AUTH_REVOKED');
 }
 async assertCurrent(principal:IntegrationA2APrincipal):Promise<void>{this.current(principal);}
}
