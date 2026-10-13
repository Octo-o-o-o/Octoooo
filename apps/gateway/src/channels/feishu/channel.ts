import type { Store } from "../../store.js";
import { FeishuChannel as ChannelService, type ChannelPorts as CorePorts } from "../../modules/channel/application/service.js";
import { ChannelStore } from "../../adapters/sqlite/channel.js";
import { digest, privateMessage, type FeishuConfig } from "./protocol.js";
import { feishuTransport, type FeishuTransport } from "./transport.js";
import { hashToken, issueToken } from "../../security.js";
export type ChannelPorts = Omit<CorePorts, "store" | "decode" | "credentialHash"> & { store: Store };
export class FeishuChannel extends ChannelService {
  declare readonly storage: ChannelStore;
  constructor(config: FeishuConfig, ports: ChannelPorts, factory: (config: FeishuConfig) => Promise<FeishuTransport> = feishuTransport) {
    super({ appId: config.appId, tenant: config.tenant, audiences: config.audiences },
      { ...ports, decode: (value) => privateMessage(value, config), credentialHash: () => hashToken(issueToken()) },
      new ChannelStore(ports.store.database, digest(["feishu", config.appId, config.tenant])), () => factory(config));
  }
}
