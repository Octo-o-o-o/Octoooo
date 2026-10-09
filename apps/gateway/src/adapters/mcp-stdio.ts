import {CredentialStore} from "./mcp-client-credentials.js";
import {McpClientSession} from "./mcp-client-session.js";
import {defaultCredentialPath} from "./mcp-client-cli.js";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

/** A local authenticated recipient bridge, not a second Vault or authority server. */
export async function runMcpStdio(env: NodeJS.ProcessEnv, options: {credentialPath?:string} = {}): Promise<void> {
  const reference=env.ANYVIA_MCP_CREDENTIAL_REF;
  const store=reference?new CredentialStore(options.credentialPath??defaultCredentialPath(),env):null;
  let session:McpClientSession|null=null;
  try {
  const profile=reference?store!.profile(reference):null;
  session=reference?new McpClientSession(store!,reference):null;
  const resource=profile?.resource??env.ANYVIA_MCP_RESOURCE, token=env.ANYVIA_MCP_ACCESS_TOKEN;
  if(reference&&token)throw new Error("Choose protected credential reference or legacy ephemeral token");
  if(profile&&env.ANYVIA_MCP_RESOURCE&&env.ANYVIA_MCP_RESOURCE!==profile.resource)throw new Error("Credential resource mismatch");
  if(!resource||!session&&(!token||!/^[-_A-Za-z0-9]{43}$/.test(token)))throw new Error("MCP credentials unavailable");
  const url=new URL(resource);
  if(url.href!==resource||url.username||url.password||url.search||url.hash||url.protocol!=="https:"&&!((profile?.allowLoopbackDevelopment??env.ANYVIA_MCP_LOOPBACK_DEVELOPMENT==="1")&&url.protocol==="http:"&&["127.0.0.1","[::1]"].includes(url.hostname)))throw new Error("MCP resource URL invalid");
  let active = false, closed = false;
  const controllers = new Set<AbortController>();
  const toolName = "anyvia_take_authorized_context";
  const errorResult = () => ({isError: true, content: [{type: "text" as const, text: "资料领取未确认；在 Anyvia 核对授权和回执。此入口不会自动重试或刷新旧权力。"}]});
  const transport = new StdioServerTransport(process.stdin, process.stdout, {maxBufferSize: 64 * 1024});
  const forward = async (toolName:string,args:unknown) => {
      if (active || closed) return errorResult();
      active = true; const controller = new AbortController(); controllers.add(controller);
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const lease=session?await session.access(controller.signal):null;
        const needed=toolName==="anyvia_take_authorized_context"?"data:read":toolName==="anyvia_report_context_use"?"receipt:write":"memory:propose";
        if(lease&&!lease.scope.split(" ").includes(needed))return errorResult();
        if(lease)session!.beforeSend(lease.revision);
        const id = randomUUID();
        const response = await fetch(resource, {
          method: "POST", redirect: "error", signal: controller.signal,
          headers: {Authorization: `Bearer ${lease?.token??token}`, "Content-Type": "application/json", Accept: "application/json", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": toolName},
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
        if(lease)session!.beforeSend(lease.revision);
        return {content: [{type: "text" as const, text: result.result.content[0].text as string}], ...(result.result.isError === true ? {isError: true} : {})};
      } catch { return errorResult(); }
      finally { clearTimeout(timer); controllers.delete(controller); active = false; }
    };
  const handle = serveStdio(() => {
    const server = new McpServer({name:"anyvia-authorized-data-stdio",version:"1.0.0"});
    const identifier=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/);
    server.registerTool(toolName,{
      description:"One-time exact Owner-queued disclosure. No search, automatic retry or refresh.",
      inputSchema:z.object({spaceId:identifier,contextId:identifier}).strict(),
      annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
    },args=>forward(toolName,args));
    server.registerTool("anyvia_report_context_use",{
      description:"Authenticated recipient statement only, requiring receipt:write. Never marks a task complete or refunds unknown budget.",
      inputSchema:z.object({spaceId:identifier,contextId:identifier,clientReceiptId:identifier,payloadDigest:z.string().regex(/^[a-f0-9]{64}$/),report:z.enum(["received","used"])}).strict(),
      annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    },args=>forward("anyvia_report_context_use",args));
    server.registerTool("anyvia_propose_memory_candidate",{
      description:"Propose only an unapproved candidate under separately consented memory:propose and an exact Owner permission.",
      inputSchema:z.object({spaceId:identifier,grantId:z.string().uuid(),eventId:z.string().uuid(),kind:z.enum(["fact","preference","direction","observation","context","case_requirement"]),semanticKey:z.string().min(1).max(200),text:z.string().min(1).max(16384)}).strict(),
      annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    },args=>forward("anyvia_propose_memory_candidate",args));
    return server;
  }, {transport, legacy:"serve",maxSubscriptions:0});
  await new Promise<void>(resolve => {
    const close = () => { if (closed) return; closed = true; for (const controller of controllers) controller.abort(); session?.close();void handle.close().finally(resolve); };
    process.stdin.once("end", close); process.stdin.once("close", close); process.once("SIGTERM", close); process.once("SIGINT", close);
  });
  }finally{session?.close();store?.close();}
}
