import {listOwnedProviderText,resolveOwnedProviderText} from '../../modules/shared/owned-provider-text.js';
import {resolveOwnedProviderMedia,listOwnedProviderMedia} from '../../modules/shared/owned-provider-media.js';
import type { DataPrincipalRegistry, DataPrincipal } from "./data-access-types.js";
import type { PersonalVault } from "./personal-vault.js";
import { ClientError } from "../../modules/shared/client-error.js";
/** Built-in process identities are local only. Remote adapters must supply an authenticated registry. */
export class LocalDataPrincipals implements DataPrincipalRegistry {
  constructor(private vault:PersonalVault,private remote?:DataPrincipalRegistry){}
  listAvailable(after="",limit=48){const remote=this.remote?.listAvailable?.(after,limit)??{principals:[],nextAfter:null};const all=[...remote.principals,...[...listOwnedProviderMedia(),...listOwnedProviderText(this.vault)].filter(p=>p.id>after)].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);const principals=all.slice(0,limit);return {principals,nextAfter:all.length>limit||remote.nextAfter?principals.at(-1)?.id??null:null};}
  resolve(id:string):DataPrincipal{
    if(id.startsWith("provider-text:"))return resolveOwnedProviderText(this.vault,id);
    if(id.startsWith("provider-media:"))return resolveOwnedProviderMedia(id);
    if(id!=="anyvia.local.compiler"&&id!=="anyvia.local.owner"){
      if(!this.remote)throw new ClientError("此处理方/接收方尚无受信身份登记，不能授予资料权",422);
      return this.remote.resolve(id);
    }
    const status=this.vault.status();if(!status.nodeId||!status.ownerId)throw new ClientError("本机节点尚未初始化",409);
    return {id,revision:1,locality:"local",providerId:"anyvia",installationId:status.nodeId,hostKeyId:"local-vault-binding",hostId:"gateway-local",connectionId:status.nodeId,sessionId:status.ownerId,audience:id};
  }
}
