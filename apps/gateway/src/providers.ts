import { parse } from "yaml";
import { validateContract } from "./contracts.js";
import { readRegularFileSync } from "./private-fs.js";

import type { Provider, ProviderInventory } from "./modules/routing/domain/provider.js";
export type { Provider, ProviderInventory } from "./modules/routing/domain/provider.js";

export class ProviderRegistry {
  private readonly byId: Map<string, Provider>;

  constructor(readonly inventory: ProviderInventory) {
    const validation = validateContract("provider-inventory", inventory);
    if (!validation.valid) {
      throw new Error(
        `Provider 清单违反契约: ${validation.errors
          .map((error) => `${error.instancePath} ${error.message ?? "校验失败"}`)
          .join("; ")}`,
      );
    }
    this.byId = new Map(
      inventory.providers.map((provider) => [provider.id, provider]),
    );
  }

  static fromFile(filename: string): ProviderRegistry {
    const value = parse(readRegularFileSync(filename)) as unknown;
    return new ProviderRegistry(value as ProviderInventory);
  }

  get(id: string): Provider | null {
    return this.byId.get(id) ?? null;
  }

  requireAllowlisted(id: string): Provider {
    const provider = this.get(id);
    if (provider === null || !provider.allowlisted) {
      throw new Error(`Provider ${id} 未显式 allowlist`);
    }
    return provider;
  }
}
