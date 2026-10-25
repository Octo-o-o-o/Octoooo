import type {PersonalA2ACredentialView} from '@anyvia/contracts/personal-execution';
export async function personalA2APublicKeyThumbprint(key:Record<string,unknown>):Promise<string>{
 const bytes=new TextEncoder().encode(JSON.stringify({crv:key.crv,kty:key.kty,x:key.x,y:key.y}));
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 return btoa(String.fromCharCode(...digest)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
/** Called only after the shared canonical Owner response validator succeeds. */
export async function personalA2AResponse(body:Record<string,unknown>,request:Record<string,unknown>):Promise<boolean>{
 if(request.action==='integration.a2a.prepare'){
  const input=request.input as Record<string,unknown>|undefined,c=body.credential as PersonalA2ACredentialView|undefined;
  if(body.kind!=='a2a_credential_prepared'||!input||!c||c.state!=='prepared'||c.id!==input.id||c.clientId!==input.clientId||c.connectionId!==input.connectionId||c.workspace.id!==input.workspaceId||c.name!==input.name||c.expiresAt!==input.expiresAt||c.commandTtlMs!==input.commandTtlMs||!Array.isArray(input.operations)||c.operations.length!==input.operations.length||!c.operations.every(op=>input.operations instanceof Array&&input.operations.includes(op)))return false;
  const key=input.publicKey as Record<string,unknown>|undefined;
  if(!key||key.kty!=='EC'||key.crv!=='P-256'||typeof key.x!=='string'||typeof key.y!=='string'||'d' in key)return false;
  try{
   // RFC7638: only the required public members, in lexicographic order.
   const jkt=await personalA2APublicKeyThumbprint(key);
   if(c.jkt!==jkt)return false;
  }catch{return false;}
  const budget=input.budget as Record<string,unknown>|undefined;
  if(!budget||Object.keys(budget).length!==Object.keys(c.budget).length||!Object.entries(c.budget).every(([k,v])=>budget[k]===v))return false;
  return body.token===null||typeof body.token==='string'&&body.token.startsWith('ava2a_'+c.id+'.');
 }
 if(body.kind!=='a2a_credentials'||body.connectionId!==request.connectionId||!Array.isArray(body.items))return false;
 const items=body.items as PersonalA2ACredentialView[];
 if(items.some(c=>c.connectionId!==request.connectionId)||new Set(items.map(c=>c.id)).size!==items.length)return false;
 if(request.action==='integration.a2a.list')return true;
 if(request.action==='integration.a2a.revoke')return items.length===1&&items[0]!.id===request.id&&items[0]!.state==='revoked'&&[request.expectedRevision,Number(request.expectedRevision)+1].includes(items[0]!.revision);
 return false;
}
