import {createHash,randomBytes} from 'node:crypto';
import {expect} from 'vitest';
import type {PersonalVaultStatus,PersonalWriteBoundary,PersonalMcpFamilies} from '@anyvia/contracts/types';
import type {mcpIdentityGateway} from './mcp-identity-gateway.js';
export async function publicProductFamily(f:Pick<Awaited<ReturnType<typeof mcpIdentityGateway>>,'url'|'request'>,expected:PersonalWriteBoundary,label='Public software fixture',scope='data:read receipt:write'){
 const response=await f.request('/v3/owner/personal/mcp-installations','POST',{action:'register',expected,input:{label,providerId:'software-product-claim',redirectUris:[f.url+'/callback'],clientType:'public'}});expect(response.status).toBe(201);const {installation}=await response.json() as {installation:{clientId:string;id:string}};
 const verifier=randomBytes(32).toString('base64url'),query=new URLSearchParams({client_id:installation.clientId,response_type:'code',redirect_uri:f.url+'/callback',resource:f.url+'/v3/mcp',scope,state:'public-state-1234567890',code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
 const authorize=await fetch(f.url+'/v3/mcp/oauth/authorize?'+query,{redirect:'manual'});expect(authorize.status).toBe(303);const id=new URL(authorize.headers.get('location')!).hash.slice('#mcp-consent='.length);
 const decision=await f.request('/v3/owner/personal/mcp-authorization-actions','POST',{action:'decide',id,revision:1,approve:true,expected});expect(decision.status).toBe(200);const {redirect}=await decision.json() as {redirect:string};
 const token=await fetch(f.url+'/v3/mcp/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:installation.clientId,code:new URL(redirect).searchParams.get('code')!,redirect_uri:f.url+'/callback',resource:f.url+'/v3/mcp',code_verifier:verifier})});expect(token.status).toBe(200);
 const families=await(await f.request('/v3/owner/personal/mcp-families?limit=50')).json() as PersonalMcpFamilies,match=families.families.find(row=>row.installationId===installation.id);expect(match?.available).toBe(true);return {...match!,accessToken:(await token.json() as {access_token:string}).access_token};
}
export function productBoundary(s:PersonalVaultStatus):PersonalWriteBoundary{return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};}
