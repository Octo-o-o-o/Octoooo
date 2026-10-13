import { requireObject } from "./validation.js";
import type { SourceObservation } from "@anyvia/contracts/resources";
import { ClientError } from "../client-error.js";
import { controlMessageView, controlText } from "../modules/agent-input/domain/commands.js";
import type { AgentInputService } from "../modules/agent-input/application/service.js";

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

export async function agentControlHttp(method: string, url: URL, service: AgentInputService, context: { owner(): void; readJson(): Promise<unknown>; observations(): SourceObservation[] }): Promise<{ status: number; body: unknown }> {
  context.owner();
  if (method === "GET" && url.pathname === "/v2/agent-control/projects") return { status: 200, body: { projects: service.ownerProjects() } };
  if (method === "GET" && url.pathname === "/v2/agent-control/unknown") return { status: 200, body: { messages: service.unknowns() } };
  if (method !== "POST") throw new ClientError("仅支持 POST", 405);
  const body = await context.readJson();
  if (url.pathname === "/v2/agent-control/projects") return { status: 201, body: service.register(body) };
  if (url.pathname === "/v2/agent-control/prepare") return { status: 200, body: await service.prepare(body) };
  if (url.pathname === "/v2/agent-control/grants") { service.grant(body); return { status: 200, body: { updated: true } }; }
  if (url.pathname === "/v2/agent-control/adopt") return { status: 201, body: await service.adoptObserved(requireObject(body), context.observations()) };
  if (url.pathname === "/v2/agent-control/reconcile") return { status: 200, body: await service.reconcile(body) };
  throw new ClientError("接口不存在", 404);
}
