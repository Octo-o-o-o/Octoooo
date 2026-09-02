import { parse } from "yaml";
import { validateContract } from "./contracts.js";
import { readRegularFileSync } from "./private-fs.js";

export interface Provider {
  id: string;
  owner: string;
  kind:
    | "computer"
    | "mobile"
    | "tablet"
    | "wearable"
    | "ambient"
    | "iot"
    | "cloud"
    | "ai-service"
    | "human";
  always_on: "yes" | "no" | "mostly" | "planned" | "TBD";
  input: string[];
  output: string[];
  compute: "full" | "limited" | "none" | "TBD";
  integration_mode:
    | "native"
    | "official-api"
    | "bridge"
    | "automation"
    | "receiver-only"
    | "hack"
    | "TBD";
  integration_reliability: "high" | "medium" | "low" | "unverified" | "TBD";
  allowlisted: boolean;
}

export interface ProviderInventory {
  schema_version: "1.0.0";
  providers: Provider[];
}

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
