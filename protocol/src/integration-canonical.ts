import {createHash,createPublicKey,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError} from './host.js';
import type {MemoryNamespace} from './integration-domain.js';

export const integrationDigest = (value: unknown): string => 'sha256:' + createHash('sha256').update(canonicalHost(value)).digest('hex');
export const integrationContentDigest = (content: string): string => 'sha256:' + createHash('sha256').update(content, 'utf8').digest('hex');
/** Native opaque tokens use protocol characters, not Host identifier syntax. */
export function integrationOpaqueToken(value:unknown):string {
  if(typeof value!=='string'||!value||Array.from(value).length>256||/\s/u.test(value)||Array.from(value).some(c=>c.codePointAt(0)!<32))throw new HostError('INVALID_REQUEST');
  return value;
}
export function integrationKeyFingerprint(key: KeyObject): string { return 'sha256:' + createHash('sha256').update((key.type === 'public' ? key : createPublicKey(key)).export({ format: 'der', type: 'spki' })).digest('hex'); }
/** Complete canonical Namespace keys, sorted by UTF-16 code units (not locale).
 * All four fields participate. Reject duplicates rather than hide ambiguity. */
export function integrationNamespaceIdentities(namespaces:readonly MemoryNamespace[]):Record<string,string>{
  if(!Array.isArray(namespaces)||!namespaces.length||namespaces.length>128)throw new HostError('INVALID_REQUEST');
  const values=namespaces.map((n:MemoryNamespace)=>{
    if(!n||Object.keys(n).sort().join(',')!=='namespaceId,ownerKind,ownerSystem,scopeLabel'||n.ownerSystem!=='octodesk'||typeof n.namespaceId!=='string'||!n.namespaceId||Array.from(n.namespaceId).length>256||/\s/u.test(n.namespaceId)||Array.from(n.namespaceId).some(c=>c.codePointAt(0)!<32)||!['local_user','account_user','department','organization'].includes(n.ownerKind)||({local_user:'local',account_user:'account',department:'department',organization:'org'} as Record<string,string>)[n.ownerKind]!==n.scopeLabel)throw new HostError('INVALID_REQUEST');
    return[canonicalHost(n),integrationDigest(n)] as const;
  });
  values.sort(([a],[b])=>a<b?-1:a>b?1:0);if(new Set(values.map(([key])=>key)).size!==values.length)throw new HostError('INVALID_REQUEST');return Object.fromEntries(values);
}
export function integrationNamespaceSetDigest(namespaces:readonly MemoryNamespace[]):string{return integrationDigest(integrationNamespaceIdentities(namespaces));}
