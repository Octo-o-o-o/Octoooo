import { expect, it } from "vitest";
import { SourceConnectors, type ConnectorDefinition } from "@anyvia/connector-api/sources";
import { ConnectorError } from "@anyvia/connector-api";
const definition = (): ConnectorDefinition => ({ id: "fixture", version: "1", nativeCompatibility: "synthetic", capabilities: ["usage"], handlers: {
  usage: () => ({ provider: "fixture", account: "synthetic", window: "hour", metric: "token_count", observer: "test", observed_at: "2026-09-29T00:00:00Z",
    received_at: "2026-09-29T00:00:00Z", value: null, resets_at: null, window_minutes: 60 }),
} });
it("freezes registered capabilities and implementations against caller mutation", () => {
  const sources = new SourceConnectors(), input = definition();
  const decode = input.handlers.usage!; sources.register(input);
  input.capabilities = ["control"];
  input.handlers.usage = () => { throw Error("changed"); };
  expect(sources.handler("fixture", "usage")({})).toEqual(decode({}));
  expect(() => sources.handler("fixture", "control")).toThrow(ConnectorError);
  sources.describe()[0]!.capabilities = ["control"];
  expect(sources.describe()[0]!.capabilities).toEqual(["usage"]);
});
it("rejects omitted, undeclared and duplicate capabilities without partial registration", () => {
  const sources = new SourceConnectors();
  expect(() => sources.register({ ...definition(), capabilities: [] })).toThrow(ConnectorError);
  expect(sources.describe()).toEqual([]);
  expect(() => sources.register({ ...definition(), handlers: {} })).toThrow(ConnectorError);
  sources.register(definition());
  expect(() => sources.register(definition())).toThrow(ConnectorError);
});
