import { NativePush as CoreNativePush } from "./modules/push/application/service.js";
import { SqlitePushRepository } from "./adapters/sqlite/push.js";
import type { Store } from "./store.js";
import type { PushAuthorization } from "./modules/push/ports/repository.js";
import type { PushProvider, PushSender } from "./modules/push/domain/types.js";
import type { Activity } from "@anyvia/contracts/types";
export * from "./modules/push/domain/types.js";
export { nativePushConfig, providerPushSender } from "./adapters/push/provider.js";
export class NativePush extends CoreNativePush {
  constructor(store: Store, authorization: PushAuthorization, enabled: PushProvider[], sender: PushSender, mayNotify: (deviceId: string, activity: Activity) => boolean) {
    super(new SqlitePushRepository(store), authorization, enabled, sender, mayNotify);
  }
}
