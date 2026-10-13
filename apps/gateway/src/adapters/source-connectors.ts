import { SourceConnectors } from "../connectors/registry.js";
import { aindleUsageInput } from "../usage-facts.js";
import { claudeHookObservation } from "./claude-observer.js";
export const builtinSources = new SourceConnectors();
builtinSources.register({ id: "claude-hooks", version: "0.1.0-local.1", nativeCompatibility: "Claude Code 2.1.259 captured hook fixtures",
  capabilities: ["observe"], handlers: { observe: (input, context) => claudeHookObservation(context.identity, input, context.observedAt, context.eventId) } });
builtinSources.register({ id: "aindle-usage", version: "0.1.0-local.1", nativeCompatibility: "existing Aindle usage ingress schema",
  capabilities: ["usage"], handlers: { usage: aindleUsageInput } });
