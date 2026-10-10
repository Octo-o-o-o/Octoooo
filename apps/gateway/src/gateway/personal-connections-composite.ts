import type {ConnectionRuntimePort,PersonalConnection,TrustedConnectionProfile} from "../modules/shared/connection-types.js";
import {ClientError} from "../modules/shared/client-error.js";
/** Routes the single W07 lifecycle by trusted installed profile. It creates no new connection ledger. */
export function composeConnectionRuntimes(codex:ConnectionRuntimePort|undefined,acp:ConnectionRuntimePort|undefined,...additional:Array<ConnectionRuntimePort|undefined>):ConnectionRuntimePort {
 const all=[codex,acp,...additional].filter((r):r is ConnectionRuntimePort=>!!r),routes=new Map<string,ConnectionRuntimePort>();
 const profile=(id:string):{runtime:ConnectionRuntimePort;profile:Readonly<TrustedConnectionProfile>}=>{const found:Array<{runtime:ConnectionRuntimePort;profile:Readonly<TrustedConnectionProfile>}>=[];for(const runtime of all){try{found.push({runtime,profile:runtime.profile(id)});}catch{/* Each implementation rejects IDs outside its fixed registry. */}}if(found.length!==1)throw new ClientError("Connection profile unavailable or ambiguous",422);return found[0]!;};
 const route=(c:Readonly<PersonalConnection>)=>{const selected=profile(c.profileId);if(selected.profile.provider!==c.provider||selected.profile.hostId!==c.hostId)throw new ClientError("Connection provider or host changed",409);routes.set(c.id,selected.runtime);return selected.runtime;};
 const pairing=(id:string)=>{const runtime=routes.get(id);if(!runtime)throw new ClientError("Pairing runtime unavailable after restart",409);return runtime;};
 return {
  profile:id=>profile(id).profile,
  profiles:()=>all.flatMap(r=>r.profiles?r.profiles():r===codex?[r.profile("codex-owned-stdio-local")]:[]),
  diagnose:(c,signal)=>route(c).diagnose(c,signal),
  async authenticate(c,methodId,signal){const runtime=route(c);if(!runtime.authenticate)throw new ClientError("Standard source authentication unavailable",422);return runtime.authenticate(c,methodId,signal);},
  observe:c=>route(c).observe?.(c)??{state:"stopped",credentials:"ephemeral"},
  async stop(id,instanceId){const runtime=routes.get(id);if(runtime)await runtime.stop(id,instanceId);else await Promise.all(all.map(r=>r.stop(id,instanceId)));routes.delete(id);},
  async beginPair(c,signal,withPairCurrent){const runtime=route(c);if(!runtime.beginPair)throw new ClientError("This provider's explicit native authentication ceremony is not connected",422);return runtime.beginPair(c,signal,withPairCurrent);},
  pairStatus(id,loginId){const runtime=pairing(id);if(!runtime.pairStatus)throw new ClientError("Provider pairing status unavailable",422);return runtime.pairStatus(id,loginId);},
  async completePair(c,loginId,signal){const runtime=route(c);if(!runtime.completePair)throw new ClientError("Provider pairing completion unavailable",422);return runtime.completePair(c,loginId,signal);},
  async cancelPair(id,loginId){const runtime=pairing(id);if(!runtime.cancelPair)throw new ClientError("Provider pairing cancellation unavailable",422);return runtime.cancelPair(id,loginId);},
 };
}
