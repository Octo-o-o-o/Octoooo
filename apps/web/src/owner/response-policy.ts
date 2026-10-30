import {personalA2AResponse} from './personal-a2a-response.js';
import type { OwnerHttpContract } from "@anyvia/contracts/browser/owner";
import {personalMemoryResponse} from './personal-memory-response.js';
import type {PersonalMemoryOwnerRequest,PersonalMemoryOwnerResult} from '@anyvia/contracts/personal-execution';

export function ownerResponseContract(method: string, path: string): OwnerHttpContract | "consumption" | null {
  if(['GET','POST'].includes(method)&&path==='/v3/owner/personal/execution')return 'personal-execution';
  if ((method === "GET" && path === "/v1/pairing-attention") || (method === "POST" && (path === "/v1/pairing-attention/clear-ignored" || /^\/v1\/pairings\/[0-9]{6}\/ignore$/.test(path)))) return "pairing-attention";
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

export function validOwnerResponse(kind: OwnerHttpContract, path: string, value: unknown, input: BodyInit | null | undefined, validate: (value: unknown) => boolean): boolean | Promise<boolean> {
  // This same-origin BFF status is private to the Owner product. It does not
  // add an SDK operation or weaken the public response validator.
  if(kind==='personal-execution'&&typeof input==='string'){
    const request=JSON.parse(input)as Record<string,unknown>;
    if(request.action==='integration.pairing.renewal.reconcile'){
      if(!value||typeof value!=='object'||Array.isArray(value))return false;const r=value as Record<string,unknown>;
      return Object.keys(r).sort().join(',')==='connectionId,disposition,kind,operationId,setupId,successorSetupId'&&r.kind==='pairing_renewal_request'&&r.setupId===request.setupId&&r.connectionId===request.connectionId&&r.operationId===request.operationId&&(r.disposition==='unpublished_expired'?r.successorSetupId===null:r.disposition==='existing'&&typeof r.successorSetupId==='string');
    }
    if(request.action==='integration.pairing.renewal.get'){
      if(!value||typeof value!=='object'||Array.isArray(value))return false;const r=value as Record<string,unknown>,p=r.inputTemplate as Record<string,unknown>|null;
      const text=(x:unknown)=>typeof x==='string'&&x.length>0,strings=(x:unknown)=>Array.isArray(x)&&x.every(text);
      return Object.keys(r).filter(k=>k!=='dispositionDigest').sort().join(',')==='approvalDigest,blockedReason,connectionId,inputTemplate,kind,setupId,successorSetupId'&&(r.dispositionDigest===undefined||r.dispositionDigest===null||typeof r.dispositionDigest==='string'&&/^sha256:[0-9a-f]{64}$/.test(r.dispositionDigest))&&r.kind==='pairing_renewal'&&r.setupId===request.setupId&&r.connectionId===request.connectionId&&typeof r.approvalDigest==='string'&&/^sha256:[0-9a-f]{64}$/.test(r.approvalDigest)&&(r.successorSetupId===null||text(r.successorSetupId))&&(r.blockedReason===null?!!p&&typeof p==='object'&&text(p.hostId)&&text(p.instancePublicKey)&&text(p.confirmedInstanceFingerprint)&&text(p.workspaceId)&&!!p.manifest&&typeof p.manifest==='object'&&['namespaceIds','operations','receivers','purposes'].every(k=>strings(p[k]))&&Number.isSafeInteger(p.maxCalls)&&Number(p.maxCalls)>0&&Number.isSafeInteger(p.maxCostMicros)&&Number(p.maxCostMicros)>=0:p===null&&text(r.blockedReason));
    }
  }
  if (!validate(value)) return false;
  const body = value as Record<string, unknown>;
  const segments = path.split("/");
  if (kind === 'personal-product-connections' && typeof input === 'string') {
    const request = JSON.parse(input) as Record<string, unknown>;
    if (request.action === 'bridge-list') return Array.isArray(body.routes) && Array.isArray(body.requests);
    if (request.action === 'bridge-configure') return body.id === request.id && body.connectionId === request.connectionId && body.target === String(request.target).trim() && typeof body.mode === 'string';
    if (request.action === 'bridge-disable-route') return body.id === request.id && body.stopped === true && body.available === false;
    if (request.action === 'bridge-ask') return body.id === request.id && body.routeId === request.routeId && body.expiresAt === request.expiresAt;
    if (request.action === 'bridge-read' || request.action === 'bridge-stop') return body.id === request.id && typeof body.delivery === 'string' && (request.action !== 'bridge-stop' || body.stopped === true);
  }
  if(kind==='personal-execution'){
    if(typeof input!=='string')return body.installed===true;
    const request=JSON.parse(input) as Record<string,unknown>;
    if(request.action==='test.stop')return body.kind==='bounded_owner_test_stopped'&&body.windowId===request.windowId&&body.executionAuthorized===false;
    if(typeof request.action==='string'&&request.action.startsWith('integration.a2a.'))return personalA2AResponse(body,request);
    if(typeof request.action==='string'&&request.action.startsWith('integration.memory.'))return personalMemoryResponse(body as unknown as PersonalMemoryOwnerResult,{...request,action:request.action.slice('integration.'.length)} as PersonalMemoryOwnerRequest);
    if(request.action==='integration.pairing.list')return body.kind==='pairing_list'&&Array.isArray(body.items);
    if(request.action==='integration.pairing.renewal.prepare')return body.kind==='pairing_status'&&body.connectionId===request.connectionId&&body.operationId===request.operationId&&body.setupId!==request.setupId&&body.grantExpiresAt===request.grantExpiresAt&&body.executionAuthorized===false;
    if(request.action==='integration.pairing.task.get')return body.kind==='pairing_list'&&body.next===null&&Array.isArray(body.items)&&body.items.length<=1&&body.items.every(v=>v&&typeof v==='object'&&(v as Record<string,unknown>).connectionId===request.connectionId&&(v as Record<string,unknown>).executionAuthorized===false);
    if(request.action==='integration.pairing.task.authorize'){
      const input=request.input as {operationId?:unknown;hostId?:unknown;manifest?:{instanceId?:unknown}}|undefined;
      return !!input&&body.kind==='pairing_status'&&body.connectionId===request.connectionId&&body.recoveryOf===null&&body.operationId===input.operationId&&body.hostId===input.hostId&&body.instanceId===input.manifest?.instanceId&&body.executionAuthorized===false;
    }
    if(['integration.pairing.get','integration.pairing.resume','integration.pairing.import','integration.pairing.disposition.import'].includes(String(request.action)))return body.kind==='pairing_status'&&body.setupId===request.setupId&&body.executionAuthorized===false;
    if(request.action==='integration.pairing.reprepare'){
      const input=request.input as {operationId?:unknown;hostId?:unknown;manifest?:{instanceId?:unknown}}|undefined;
      return !!input&&body.kind==='pairing_status'&&body.recoveryOf===request.setupId&&body.operationId===input.operationId&&body.hostId===input.hostId&&body.instanceId===input.manifest?.instanceId&&body.executionAuthorized===false;
    }
    if(request.action==='integration.pairing.prepare'){
      const input=request.input as {operationId?:unknown;hostId?:unknown;manifest?:{instanceId?:unknown}}|undefined,file=body.file as {proposal?:{body?:{inviteId?:unknown;connectionId?:unknown;hostId?:unknown;octodeskInstanceId?:unknown}};placement?:{connectionId?:unknown}}|undefined,p=file?.proposal?.body;
      return !!input&&body.kind==='pairing_prepared'&&body.state==='proposed'&&body.operationId===input.operationId&&body.hostId===input.hostId&&body.instanceId===input.manifest?.instanceId&&p?.inviteId===body.setupId&&p?.connectionId===body.connectionId&&p?.hostId===body.hostId&&p?.octodeskInstanceId===body.instanceId&&file?.placement?.connectionId===body.connectionId;
    }
    if(request.action==='integration.auth.prepare'||request.action==='integration.auth.renew'){
      const draft=request.draft as Record<string,unknown>|undefined;return !!draft&&body.kind==='authentication_challenge'&&body.operationId===draft.operationId&&body.operation===draft.operation&&body.workspaceId===draft.workspaceId&&body.nativeObjectId===draft.objectId&&body.nativeRevision===draft.expectedRevision;
    }
    if(request.action==='integration.auth.confirm')return body.kind==='authentication_confirmed'&&body.challengeId===request.challengeId&&['verified','consumed'].includes(String(body.state));
    if(request.action==='integration.command.submit')return body.kind==='operation'&&body.operationId===(request.draft as {operationId?:unknown}|undefined)?.operationId;
    if(request.action==='integration.control.authenticate'||request.action==='integration.control.renewAuthentication')return body.kind==='authentication_challenge'&&body.operationId===request.id;
    if(String(request.action).startsWith('integration.control.')){
      const input=request.input as {draft?:{connectionId?:unknown;operationId?:unknown}}|undefined,connectionId=request.action==='integration.control.prepare'?input?.draft?.connectionId:request.connectionId,value=body.intent as {id?:unknown;connectionId?:unknown;operationId?:unknown}|null;
      return body.kind==='control_intent'&&body.connectionId===connectionId&&(value===null?request.action==='integration.control.get':value?.connectionId===connectionId&&(!request.id||value.id===request.id)&&(!input?.draft?.operationId||value.operationId===input.draft.operationId));
    }
    if(request.action==='integration.operation.list')return body.kind==='operation_history'&&body.connectionId===request.connectionId;
    if(request.action==='integration.operation.get')return body.kind==='operation'&&body.operationId===request.operationId;
    if(request.action==='integration.operation.result'){
      const receipt=body.receipt as {connectionId?:unknown;operationId?:unknown}|null;
      return body.kind==='operation_result'&&body.operationId===request.operationId&&(receipt===null||receipt?.connectionId===request.connectionId&&receipt.operationId===request.operationId);
    }
    if(request.action==='registration.options')return typeof body.id==='string'&&!!body.options&&typeof body.options==='object'&&'user'in body.options;
    if(request.action==='login.options')return typeof body.id==='string'&&!!body.options&&typeof body.options==='object'&&!('user'in body.options);
    if(request.action==='registration.finish')return body.registered===true;
    if(request.action==='login.finish'||request.action==='session')return body.authenticated===true;
    if(request.action==='session.logout')return body.authenticated===false;
    if(request.action==='session.rotate')return body.rotated===true;
    if(request.action==='hosts.status')return Array.isArray(body.addresses)&&typeof body.state==='string'&&Object.hasOwn(body,'identity');
    if(request.action==='hosts.list')return Array.isArray(body.nodes)&&Array.isArray(body.pending)&&typeof body.observedAt==='number';
    if(request.action==='hosts.bootstrap')return body.fileName==='anyvia-host.anyvia-host'&&typeof body.bootstrap==='object'&&body.bootstrap!==null;
    if(request.action==='hosts.restore')return typeof body.ticketPublicKey==='string'&&!!body.address;
    if(request.action==='hosts.pairing.approve')return typeof body.node_id==='string';
    if(request.action==='hosts.certificate.recover'){const input=(request.request as {input?:{nodeId?:unknown}}|undefined)?.input;return !!input&&body.node_id===input.nodeId;}
    if(request.action==='hosts.manage')return body.nodeId===request.nodeId&&body.operation===request.operation&&body.recorded===true;
    if(request.action==='hosts.start'){const network=request.network as {bind?:unknown;port?:unknown}|undefined,address=body.address as {host?:unknown;port?:unknown}|undefined;return !!network&&!!address&&address.host===network.bind&&(network.port===0||address.port===network.port)&&typeof body.ticketPublicKey==='string';}
    if(request.action==='recovery.connect')return body.configured===true;
    if(request.action==='recovery.request'){
      if(typeof body.requestId!=='string'||body.fileName!=='anyvia-recovery-request-'+body.requestId+'.anyvia-pair'||typeof body.content!=='string'||body.content.includes('PRIVATE KEY'))return false;
      try{const publicRequest=JSON.parse(body.content) as Record<string,unknown>;return publicRequest.format==='anyvia.recovery.pair-request/1'&&publicRequest.requestId===body.requestId&&publicRequest.expiresAt===body.expiresAt;}catch{return false;}
    }
    const confirmed=request.confirmed as Record<string,unknown>|undefined;
    return request.action==='identity.link'&&!!confirmed&&body.state==='active'&&body.tenantId===confirmed.tenantId&&body.actorId===confirmed.actorId&&body.deviceId===confirmed.deviceId&&body.revision===Number(confirmed.expectedRevision)+1;
  }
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
