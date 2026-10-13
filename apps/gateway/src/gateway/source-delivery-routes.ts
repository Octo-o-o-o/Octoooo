export const sourceDeliveryHttpEntries = [
  { method: "PUT", path: "/v2/source-deliveries/:uuid", actor: "source", scope: "source-delivery:create", useCase: "sourceDelivery.accept" },
  { method: "GET", path: "/v2/source-deliveries/:uuid", actor: "source", scope: "source-delivery:query", useCase: "sourceDelivery.query" },
] as const;
