import type { DataPrincipalRegistry, DataPrincipal } from "./data-access-types.js";
import type { PersonalVault } from "./personal-vault.js";
import { ClientError } from "../../modules/shared/client-error.js";
/** Built-in process identities are local only. Remote adapters must supply an authenticated registry. */
export class LocalDataPrincipals implements DataPrincipalRegistry {
  constructor(private vault:PersonalVault,private remote?:DataPrincipalRegistry){}
  listAvailable(after="",limit=48){return this.remote?.listAvailable?.(after,limit)??{principals:[],nextAfter:null};}
  resolve(id:string):DataPrincipal{
    if(id!=="anyvia.local.compiler"&&id!=="anyvia.local.owner"){
      if(!this.remote)throw new ClientError("此处理方/接收方尚无受信身份登记，不能授予资料权",422);
      return this.remote.resolve(id);
    }
    const status=this.vault.status();if(!status.nodeId||!status.ownerId)throw new ClientError("本机节点尚未初始化",409);
    return {id,revision:1,locality:"local",providerId:"anyvia",installationId:status.nodeId,hostKeyId:"local-vault-binding",hostId:"gateway-local",connectionId:status.nodeId,sessionId:status.ownerId,audience:id};
  }
}
