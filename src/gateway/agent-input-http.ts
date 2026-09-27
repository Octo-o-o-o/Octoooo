import { ClientError } from "../client-error.js";
import { controlMessageView, controlText } from "../agent-input/commands.js";
import type { AgentInputService } from "../agent-input/service.js";

export async function agentInputHttp(method: string, url: URL, service: AgentInputService, context: {
  authorize(): string;
  readJson(): Promise<unknown>;
}): Promise<{ status: number; body: unknown }> {
  const device = context.authorize();
  if (method === "GET" && url.pathname === "/v2/agent-input/catalog") return { status: 200, body: { protocol: "anyvia-agent-input/1", projects: service.projects(device), sessions: service.sessions(device) } };
  if (method === "GET" && url.pathname === "/v2/agent-input/queue") return { status: 200, body: service.messages(device, controlText(url.searchParams.get("session_id"))) };
  if (method === "GET" && url.pathname === "/v2/agent-input/request") return { status: 200, body: controlMessageView(service.get(device, controlText(url.searchParams.get("request_id")))) };
  if (method === "POST" && ["/v2/agent-input/requests", "/v2/agent-input/actions"].includes(url.pathname)) {
    const input = await context.readJson();
    if (context.authorize() !== device) throw new ClientError("设备身份已变化", 403);
    return url.pathname.endsWith("/requests") ? { status: 202, body: controlMessageView(service.submit(device, input)) }
      : { status: 200, body: controlMessageView(await service.action(device, input)) };
  }
  throw new ClientError("接口不存在", 404);
}
