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
  schema_version: "1.1.0";
  providers: Provider[];
}
