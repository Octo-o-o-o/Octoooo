import type {ChildProcessWithoutNullStreams} from "node:child_process";
import type { ControlConnector, SessionState, TargetRef } from "@anyvia/connector-api";
import { AcpTransport } from "./acp-transport.js";
import { AcpHumanRequests } from "./acp-human-requests.js";

export type AcpProfile = "generic-acp" | "antigravity-cli-acp" | "gemini-cli-acp" | "cursor-cli-acp" | "hermes-acp" | "grok-build-acp";
export const acpProfiles = {
  "grok-build-acp": { args: ["agent", "--no-leader", "stdio"], documentation: "https://docs.x.ai/build/cli/headless-scripting" },
  "generic-acp": { args: [] as string[], documentation: "https://agentclientprotocol.com/protocol/v1/initialization" },
  "antigravity-cli-acp": { args: ["acp"], documentation: "https://antigravity.google/docs/cli/reference" },
  "gemini-cli-acp": { args: ["--acp"], documentation: "https://geminicli.com/docs/cli/acp-mode/" },
  "cursor-cli-acp": { args: ["acp"], documentation: "https://prod.cursor.com/docs/cli/acp" },
  "hermes-acp": { args: ["acp"], documentation: "https://hermes-agent.nousresearch.com/docs/user-guide/features/acp" },
} as const;

/** The caller pins a dedicated installed executable; a profile label is not vendor attestation. */
export function acpControl(input: {
  profile: AcpProfile;
  target: TargetRef;
  executable: string;
  prefixArgs: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  ownedChild: ChildProcessWithoutNullStreams;
}): ControlConnector {
  if (!input.ownedChild) throw new Error("ACP control requires an owned OS-isolated process");
  const transport = new AcpTransport({ ...input, args: [...input.prefixArgs, ...acpProfiles[input.profile].args] }, input.ownedChild);
  let prepared: ReturnType<AcpTransport["initialize"]> | undefined;
  const prepare = () => prepared ??= transport.initialize();
  const inspect = (id: string): SessionState => {
    const status = transport.sessionStatus(id);
    if (!status.known) throw new Error("Session was not created in this exclusive ACP runtime");
    return {
      id, ref: { ...input.target, id }, availability: status.connected ? "loaded" : "unknown",
      busy: status.busy, interaction: transport.snapshot().some((p) => p.ref.sessionId === id && p.state === "pending"),
      appendable: false, turns: [],
      policy: { filesystem: "unknown", approval: "unknown", network: "unknown", source: "create-receipt" },
      diagnostic: { protocol: "acp-v1", coverage: "connection_only", internalToolIsolation: "unverified" },
    };
  };
  return {
    id: input.profile, target: structuredClone(input.target), capabilities: ["create", "inspect"],
    authentication:{methods:()=>transport.authenticationMethods(),authenticate:id=>transport.authenticate(id)},
    humanRequests: new AcpHumanRequests(transport), stopped: transport.closed, prepare,
    invocations: {
      begin: (invocationId, sessionId, text,authorizeWrite) => transport.begin(invocationId, sessionId, text,authorizeWrite),
      inspect: (invocationId) => transport.inspect(invocationId),
      cancel: (sessionId) => transport.cancel(sessionId),
    },
    handlers: {
      create: async () => { await prepare(); return inspect(await transport.createSession(input.cwd)); },
      inspect: async (id) => inspect(id),
    },
    checkTarget: () => { if (transport.sessionStatus("").connected === false) throw new Error("ACP runtime disconnected; reconciliation required"); },
    matches: (session, id) => session.ref.host === input.target.host && session.ref.instance === input.target.instance && session.ref.target === input.target.target && session.id === session.ref.id && (id === undefined || id === session.id),
    diagnostic: (session) => ({ protocol: "acp-v1", sessionId: session.id, state: inspect(session.id), nativeTurnId: null }),
    close: () => transport.close(),
  };
}
