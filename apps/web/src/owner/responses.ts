import { validOwnerHttpContract, type OwnerHttpContract } from "@anyvia/contracts/browser/owner";

export function ownerResponseContract(method: string, path: string): OwnerHttpContract | "consumption" | null {
  if(["GET","POST"].includes(method)&&path==="/v3/owner/personal/saydo-business")return "personal-saydo-business";
  if(["GET","POST"].includes(method)&&path==="/v3/owner/personal/backup")return "personal-backup";
  if(method==="POST"&&path==="/v3/owner/personal/followup")return "personal-followup";
  if(["GET","POST"].includes(method)&&path==="/v3/owner/personal/maintenance")return "personal-maintenance";
  if(method==="POST"&&path==="/v3/owner/personal/device-artifacts")return "personal-device-artifacts";
  if(method==="GET"&&path==="/v3/owner/personal/attention-review")return "personal-attention-review";
  if(method==="GET"&&path==="/v3/owner/personal/attention-return")return "personal-attention-return";
  if(method==="POST"&&path==="/v3/owner/personal/mandate-response-compile")return "personal-mandate-response-compile";
  if(path==="/v3/owner/personal/mandate-response")return method==="GET"?"personal-mandate-response":method==="POST"?"personal-dispatch":null;
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/artifacts")return "personal-artifacts";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/saydo-events")return "personal-saydo-events";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/attention-policy")return "personal-attention-policy";
  if(method==="GET"&&path==="/v3/owner/personal/attention-inbox")return "personal-attention-inbox";
  if(method==="POST"&&path==="/v3/owner/personal/connections/saydo")return "personal-saydo-connection";
  if(method==="POST"&&path==="/v3/owner/personal/device-media")return "personal-device-media";
  if(method==="POST"&&path==="/v3/owner/personal/device-input")return "personal-device-input";
  if(method==="POST"&&path==="/v3/owner/personal/device-access")return "personal-device-access";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/openclaw-invocations")return "personal-openclaw-invocations";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/opencode-invocations")return "personal-opencode-invocations";
  if(method==="POST"&&path==="/v3/owner/personal/acp-invocations")return "personal-acp-invocations";
  if(method==="POST"&&path==="/v3/owner/personal/claude-invocations")return "personal-claude-invocations";
  if(method==="GET"&&path==="/v3/owner/personal/onboarding-trials")return "personal-onboarding-trials";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/onboarding")return "personal-onboarding";
  if(method==="GET"&&path==="/v3/owner/personal/workspace-history")return "personal-workspace-history";
  if(method==="GET"&&path==="/v3/owner/personal/workspace-pending")return "personal-workspace-pending";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/product-connections")return "personal-product-connections";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/connections")return "personal-connections";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/key-rotation")return "personal-key-rotation";
  if(path==="/v3/owner/personal/candidate-permissions")return method==="GET"?"personal-candidate-permissions":"personal-candidate-permission";
  if(path==="/v3/owner/personal/mcp-installations")return "personal-mcp-installations";
  if(path==="/v3/owner/personal/mcp-families")return "personal-mcp-families";
  if(method==="GET"&&path==="/v3/owner/personal/mcp-authorization-requests")return "personal-mcp-authorization-request";
  if(method==="POST"&&path==="/v3/owner/personal/mcp-authorization-actions")return "personal-mcp-authorization-result";
  if(method==="POST"&&path==="/v3/owner/personal/native-status-reconcile")return "personal-dispatch";
  if(path==="/v3/owner/personal/native-status")return method==="GET"?"personal-native-status":method==="POST"?"personal-dispatch":null;
  if(method==="POST"&&path==="/v3/owner/personal/native-status-compile")return "personal-native-status-compile";
  if(method==="GET"&&path==="/v3/owner/personal/data-record-options")return "personal-data-record-options";
  if(method==="GET"&&path==="/v3/owner/personal/data-grant-list")return "personal-data-grant-list";
  if(method==="GET"&&path==="/v3/owner/personal/data-grant-budget")return "personal-data-grant-budget";
  if(method==="GET"&&path==="/v3/owner/personal/data-grant-history")return "personal-data-grant-history";
  if(method==="GET"&&path==="/v3/owner/personal/data-grant-version")return "personal-data-grant-version";
  if(method==="GET"&&path==="/v3/owner/personal/data-context-list")return "personal-data-context-list";
  if(method==="GET"&&path==="/v3/owner/personal/data-context-receipt")return "personal-data-context-receipt";
  if(method==="GET"&&path==="/v3/owner/personal/data-principals")return "personal-data-principals";
  if(method==="POST"&&path==="/v3/owner/personal/decision-session")return "personal-decision-session";
  if(method==="GET"&&path==="/v3/owner/personal/mandate-budget")return "personal-mandate-budget";
  if(method==="POST"&&path==="/v3/owner/personal/mandate-preview")return "personal-mandate-preview";
  if ((method === "GET" || method === "POST") && path === "/v3/owner/personal/data-grants") return "personal-data-grant";
  if (method === "POST" && path === "/v3/owner/personal/data-contexts") return "personal-data-context";
  if((method==="GET"||method==="POST")&&path==="/v3/owner/personal/human-draft")return "personal-human-draft";
  if(path==="/v3/owner/personal/decision-auth")return method==="GET"?"personal-decision-auth-status":method==="POST"?"personal-decision-auth":null;
  if(method==="POST"&&path==="/v3/owner/personal/decision-session")return "personal-decision-session";
  if(method==="POST"&&path==="/v3/owner/personal/human-actions")return "personal-human-action";
  if(method==="GET"&&path==="/v3/owner/personal/human-sources")return "personal-human-sources";
  if(method==="POST"&&path==="/v3/owner/personal/human-sources")return "personal-human-source";
  if(method==="GET"&&path==="/v3/owner/personal/human-requests")return "personal-human-requests";
  if(method==="GET"&&path==="/v3/owner/personal/human-history")return "personal-human-history";
  if(method==="GET"&&path==="/v3/owner/personal/human-version")return "personal-human-version";
  if ((method === "GET" || method === "POST") && path === "/v3/owner/personal/local-unlock") return "personal-local-unlock";
  if (method === "POST" && ["/v3/owner/personal/mandates","/v3/owner/personal/mandate-actions"].includes(path)) return "personal-mandate";
  if (method === "GET") {
    if(path === "/v3/owner/personal/mandates") return "personal-mandates";
    if(path === "/v3/owner/personal/mandate-history") return "personal-mandate-history";
    if(path === "/v3/owner/personal/mandate-version") return "personal-mandate-version";
 if(path==="/v3/owner/personal/case-obligation-history")return "personal-obligation-history";
 if(path==="/v3/owner/personal/case-obligation-version")return "personal-obligation-version";
    if(path==="/v3/owner/personal/case-obligations")return "personal-obligations";
    if(path === "/v3/owner/personal/cases") return "personal-cases";
    if(path === "/v3/owner/personal/case-history") return "personal-case-history";
    if(path === "/v3/owner/personal/case-version") return "personal-case-version";
    const fixed: Record<string, OwnerHttpContract | "consumption"> = {
      "/v3/owner/personal/attachment-links": "personal-attachment-links",
      "/v3/owner/personal/attachments": "personal-attachments",
      "/v3/owner/personal/dispatches": "personal-dispatches",
      "/v3/owner/personal/vault": "personal-vault", "/v3/owner/personal/spaces": "personal-spaces",
      "/v3/owner/personal/records": "personal-records", "/v3/owner/personal/export": "personal-export",
      "/v3/owner/personal/record-history": "personal-record-history", "/v3/owner/personal/record-version": "personal-record-version",
      "/v3/owner/personal/record-search": "personal-record-search",
      "/v3/owner/personal/context-preview": "personal-context",
      "/v1/devices": "devices", "/v1/pairings": "pairings", "/v1/context": "context", "/v1/test-inbox": "replies",
      "/v1/owner/activities": "activity-page", "/v2/owner/management": "management", "/v2/owner/feishu": "feishu",
      "/v2/owner/presentation/profiles": "profiles", "/v2/owner/consumption": "consumption",
    };
    if (fixed[path]) return fixed[path];
    if (/^\/v1\/owner\/activities\/[a-f0-9-]{36}$/.test(path)) return "activity-detail";
    if (/^\/v1\/activities\/[a-f0-9-]{36}\/why$/.test(path)) return "routing";
    if (/^\/v1\/owner\/devices\/[^/]+\/query-grant$/.test(path)) return "authorization";
    if (/^\/v2\/owner\/presentation\/devices\/[^/]+\/preferences$/.test(path)) return "preferences";
  }
  if (method === "POST") {
    if(path==="/v3/owner/personal/case-obligations"||path==="/v3/owner/personal/case-obligation-actions")return "personal-obligation";
    if(path === "/v3/owner/personal/cases") return "personal-case";
    if(path === "/v3/owner/personal/case-actions") return "personal-case-action";
    const fixed: Record<string, OwnerHttpContract> = {
      "/v3/owner/personal/attachment-links": "personal-attachment-links",
      "/v3/owner/personal/attachments": "personal-attachment", "/v3/owner/personal/attachment-actions": "personal-attachment-deletion",
      "/v3/owner/personal/import": "personal-import", "/v3/owner/personal/dispatches": "personal-dispatch", "/v3/owner/personal/dispatch-grants": "personal-dispatch-grant",
      "/v3/owner/personal/vault": "personal-vault", "/v3/owner/personal/spaces": "personal-space",
      "/v3/owner/personal/search-index": "personal-record-search",
      "/v3/owner/personal/records": "personal-record", "/v3/owner/personal/record-actions": "personal-action",
      "/v1/context": "context-update", "/v2/owner/feishu": "feishu", "/v2/owner/presentation/profiles": "profile-saved",
      "/v2/owner/presentation/preferences": "preferences", "/v2/owner/presentation/grants": "granted",
      "/v2/owner/presentation/hitl": "hitl", "/v2/owner/presentation/avatars": "avatar-staged",
      "/v2/owner/presentation/avatars/publish": "avatar-published",
    };
    if (fixed[path]) return fixed[path];
    if (/^\/v1\/pairings\/[0-9]{6}\/approve$/.test(path)) return "approval";
    if (/^\/v1\/devices\/[a-z0-9][a-z0-9-]{1,62}\/revoke$/.test(path)) return "revoke";
    if (/^\/v1\/devices\/[a-z0-9][a-z0-9-]{1,62}\/rotate$/.test(path)) return "rotate";
    if (/^\/v2\/owner\/presentation\/profiles\/[a-f0-9]{32}\/secret$/.test(path)) return "secret-stored";
    if (/^\/v2\/owner\/presentation\/profiles\/[a-f0-9]{32}\/revoke$/.test(path)) return "profile-revoked";
    if (/^\/v2\/owner\/presentation\/avatars\/[a-f0-9]{32}\/grants$/.test(path)) return "avatar-granted";
  }
  if (method === "PATCH" && /^\/v2\/owner\/presentation\/profiles\/[a-f0-9]{32}$/.test(path)) return "profile-saved";
  if (method === "PUT") {
    if (path === "/v3/owner/personal/attachment-content") return "personal-attachment";
    if (/^\/v1\/owner\/devices\/[^/]+\/(query-grant|parent)$/.test(path)) return "authorization";
    if (/^\/v2\/owner\/management\/(device|source)\/[^/]+$/.test(path)) return "updated";
  }
  return null;
}

export function validOwnerResponse(kind: OwnerHttpContract, path: string, value: unknown, input?: BodyInit | null): boolean {
  if (!validOwnerHttpContract(kind, value)) return false;
  const body = value as Record<string, unknown>;
  const segments = path.split("/");
  if(kind==="personal-saydo-business"){
    if(typeof input!=="string")return Array.isArray(body.jobs);
    const request=JSON.parse(input) as Record<string,unknown>;
    if(request.action==='model-info')return 'model' in body;
    const job=body.job as {id?:unknown;state?:unknown}|undefined;
    if(request.action==='register')return job?.id===(request.input as {id?:unknown})?.id&&job?.state==='active';
    if(request.action==='revoke')return job?.id===request.id&&job?.state==='revoked';
    const result=body.result as {kind?:unknown;state?:unknown}|undefined;
    if(request.action==='status')return result?.kind==='status';
    return request.action==='run'&&(result?.state==='completed'||result?.kind==='awaiting_source_confirmation');
  }
  if(kind==="personal-saydo-events"){
    if(typeof input!=="string")return 'mappings' in body||'items' in body;
    const request=JSON.parse(input) as Record<string,unknown>;
    if(request.action==='sync_window')return body.state==='window_ended';
    if(request.action==='sync')return ['empty','blocked_unknown','acknowledged'].includes(String(body.state));
    const mapping=body.mapping as {id?:unknown;state?:unknown}|undefined;
    return !!mapping&&(request.action==='register'?mapping.id===(request.mapping as {id?:unknown})?.id:request.action==='revoke'&&mapping.id===request.id&&mapping.state==='revoked');
  }
  if(kind==="personal-saydo-connection"){
    if(typeof input!=="string")return false;
    const request=JSON.parse(input) as Record<string,unknown>;
    if(request.action==="prepare")return body.connectionId===request.id&&typeof body.publicKey==="string"&&typeof body.instanceId==="string";
    if(request.action==="state")return typeof body.identity==="object"&&body.identity!==null&&body.taskCapability==="not_verified";
    if(request.action==="register")return !('identity' in body)&&body.state==="configured"&&body.taskCapability==="not_verified";
    return request.action==="erase"&&typeof body.erased==="number"&&body.remoteRevocation==="not_confirmed";
  }
  if (kind === "activity-detail" && (body.activity as { id: string }).id !== segments[4]) return false;
  if (kind === "routing" && body.activity_id !== segments[3]) return false;
  if ((kind === "revoke" || kind === "rotate") && ((body.device as { id: string }).id !== segments[3]
    || ((body.device as { revoked_at: string | null }).revoked_at === null) !== (kind === "rotate"))) return false;
  if (kind === "profile-saved" && segments.length === 6 && body.id !== segments[5]) return false;
  if (typeof input === "string" && ["hitl", "avatar-published", "context-update", "approval"].includes(kind)) {
    const request = JSON.parse(input) as Record<string, unknown>;
    if (kind === "hitl" && (body.enabled !== request.enabled || body.device_id !== (request.enabled ? request.device_id : null))) return false;
    if (kind === "avatar-published" && body.id !== request.id) return false;
    if (kind === "context-update" && (body.context as { context: string }).context !== request.context) return false;
    if (kind === "approval" && (body.role !== request.role || body.target !== request.target
      || JSON.stringify([...(body.scopes as string[])].sort()) !== JSON.stringify([...(request.scopes as string[])].sort()))) return false;
  }
  return true;
}
