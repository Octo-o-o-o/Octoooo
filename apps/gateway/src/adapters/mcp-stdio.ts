import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

/** A local authenticated recipient bridge, not a second Vault or authority server. */
export async function runMcpStdio(env: NodeJS.ProcessEnv): Promise<void> {
  const resource = env.ANYVIA_MCP_RESOURCE, token = env.ANYVIA_MCP_ACCESS_TOKEN;
  if (!resource || !token || !/^[-_A-Za-z0-9]{43}$/.test(token)) throw new Error("MCP requires an OAuth access-token reference and canonical resource");
  let url: URL;
  try { url = new URL(resource); } catch { throw new Error("MCP resource URL is invalid"); }
  if (url.href !== resource || url.username || url.password || url.search || url.hash ||
    url.protocol !== "https:" && !(env.ANYVIA_MCP_LOOPBACK_DEVELOPMENT === "1" && url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error("MCP resource requires HTTPS or explicit loopback development");
  let active = false, closed = false;
  const controllers = new Set<AbortController>();
  const toolName = "anyvia_take_authorized_context";
  const errorResult = () => ({isError: true, content: [{type: "text" as const, text: "资料领取未确认；在 Anyvia 核对授权和回执。此入口不会自动重试或刷新旧权力。"}]});
  const transport = new StdioServerTransport(process.stdin, process.stdout, {maxBufferSize: 64 * 1024});
  const handle = serveStdio(() => {
    const server = new McpServer({name: "anyvia-authorized-data-stdio", version: "1.0.0"});
    server.registerTool(toolName, {
      description: "One-time retrieval of an exact Owner-queued context through your authenticated Anyvia node. No vault search, Agent control, automatic retry or token refresh. This local process is the authorized recipient host.",
      inputSchema: z.object({spaceId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/), contextId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/)}).strict(),
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
    }, async args => {
      if (active || closed) return errorResult();
      active = true; const controller = new AbortController(); controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const id = randomUUID();
        const response = await fetch(resource, {
          method: "POST", redirect: "error", signal: controller.signal,
          headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": toolName},
          body: JSON.stringify({jsonrpc: "2.0", id, method: "tools/call", params: {name: toolName, arguments: args, _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": {name: "anyvia-local-stdio-recipient", version: "1.0.0"}, "io.modelcontextprotocol/clientCapabilities": {},
          }}}),
        });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) { await response.body?.cancel(); return errorResult(); }
        const reader = response.body?.getReader(); if (!reader) return errorResult();
        let length = 0; const chunks: Uint8Array[] = [];
        for (;;) { const next = await reader.read(); if (next.done) break; length += next.value.byteLength; if (length > 256 * 1024) { await reader.cancel(); return errorResult(); } chunks.push(next.value); }
        const result = JSON.parse(Buffer.concat(chunks, length).toString("utf8")) as {id?: unknown; jsonrpc?: unknown; result?: {isError?: unknown; content?: unknown}};
        if (closed || controller.signal.aborted || result.id !== id || result.jsonrpc !== "2.0" || !result.result ||
          !Array.isArray(result.result.content) || result.result.content.length !== 1 ||
          result.result.content[0]?.type !== "text" || typeof result.result.content[0]?.text !== "string" ||
          result.result.isError !== undefined && typeof result.result.isError !== "boolean") return errorResult();
        return {content: [{type: "text" as const, text: result.result.content[0].text as string}], ...(result.result.isError === true ? {isError: true} : {})};
      } catch { return errorResult(); }
      finally { clearTimeout(timer); controllers.delete(controller); active = false; }
    });
    return server;
  }, {transport, legacy: "serve", maxSubscriptions: 0});
  await new Promise<void>(resolve => {
    const close = () => { if (closed) return; closed = true; for (const controller of controllers) controller.abort(); void handle.close().finally(resolve); };
    process.stdin.once("end", close); process.stdin.once("close", close); process.once("SIGTERM", close); process.once("SIGINT", close);
  });
}
