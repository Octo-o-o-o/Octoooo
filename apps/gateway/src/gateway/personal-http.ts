import {personalSaydoBusinessHttp} from './personal-saydo-business-http.js';
import type {PersonalCloudBackup} from '../backup-cloud/service.js';
import {personalBackupHttp} from '../backup-cloud/owner-http.js';
import type {PersonalFollowups} from '../adapters/sqlite/personal-followups.js';
import {personalFollowupHttp} from './personal-followup-http.js';
import {personalAcpHttp} from "./personal-acp-http.js";
import type {PersonalMaintenance} from '../adapters/sqlite/personal-maintenance.js';
import {personalMaintenanceHttp} from './personal-maintenance-http.js';
import {personalMandateResponseHttp} from "./personal-mandate-response-http.js";
import type {PersonalMandateResponses} from "../adapters/sqlite/personal-mandate-responses.js";
import {personalArtifactsHttp} from "./personal-artifacts-http.js";
import type {PersonalArtifacts} from "../adapters/sqlite/personal-artifacts.js";
import {personalSaydoEventHttp} from './personal-saydo-event-http.js';
import type {PersonalAttention} from "../adapters/sqlite/personal-attention.js";
import {personalAttentionHttp} from "./personal-attention-http.js";
import type {SaydoLocalServices} from "../adapters/saydo/connection-runtime.js";
import {personalSaydoHttp} from "./personal-saydo-http.js";
import {personalOpenClawHttp} from "./personal-openclaw-http.js";
import {personalOpenCodeHttp} from "./personal-opencode-http.js";
import {personalClaudeHttp} from "./personal-claude-http.js";
import {personalOnboardingHttp} from "./personal-onboarding-http.js";
import type {PersonalOnboarding} from "../adapters/sqlite/personal-onboarding.js";
import {personalWorkspaceHttp} from "./personal-workspace-http.js";
import type {PersonalWorkspace} from "../adapters/sqlite/personal-workspace.js";
import {personalProductConnectionsHttp} from "./personal-product-connections-http.js";
import type {PersonalProductConnections} from "../adapters/sqlite/personal-product-connections.js";
import type {PersonalConnectionTrials} from "../adapters/sqlite/personal-connection-trials.js";
import type {PersonalConnections} from "../adapters/sqlite/personal-connections.js";
import {personalConnectionsHttp} from "./personal-connections-http.js";
import {personalKeyRotationHttp} from "./personal-key-rotation-http.js";
import type {PersonalKeyRotationJournal} from "../adapters/sqlite/personal-key-rotation-journal.js";
import {personalMcpOwnerHttp} from "./personal-mcp-owner-http.js";
import type {PersonalMcpIdentity} from "../adapters/sqlite/personal-mcp-identity.js";
import {personalNativeStatusHttp} from "./personal-native-status-http.js";
import type { PersonalDataAccess } from "../adapters/sqlite/personal-data-access.js";
import { personalDataHttp } from "./personal-data-http.js";
import { parsePersonalWriteBoundary } from "./personal-write-boundary-http.js";
import type { PersonalHumanRuntime } from "./personal-human-runtime.js";
import { personalHumanHttp } from "./personal-human-http.js";
import type { PersonalMandates } from "../adapters/sqlite/personal-mandates.js";
import { personalMandateHttp } from "./personal-mandate-http.js";
import type { PersonalCases } from "../adapters/sqlite/personal-cases.js";
import { personalCaseHttp } from "./personal-case-http.js";
import type { PersonalRecordInput } from "@anyvia/contracts/types";
import { PersonalImportError, type PersonalImport, type PersonalImportBinding } from "../adapters/sqlite/personal-import.js";
import type { PersonalVault } from "../adapters/sqlite/personal-vault.js";
import type { PersonalDispatch, DispatchGrantInput, DispatchInput } from "../adapters/sqlite/personal-dispatch.js";
import type { LocalUnlockService } from "../modules/personal/ports/local-unlock.js";
import { personalExportHttp } from "./personal-export-http.js";
import type { PersonalExport } from "../adapters/sqlite/personal-export.js";
import type { PersonalAttachments } from "../adapters/sqlite/personal-attachments.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { personalAttachmentHttp } from "./personal-attachment-http.js";
import { assertOnlyKeys, HttpError, requireObject, requireText } from "./validation.js";

import { personalHttpRoutes } from "./personal-routes.js";
import { personalTrayStatus } from "./personal-tray-status.js";

/** Owner-only entrypoint. Existing device QueryGrants confer no personal-vault access. */
export async function personalHttp(method: string, url: URL, context: {
  followups?:PersonalFollowups|null;
  backup?:PersonalCloudBackup|null;
  maintenance?:PersonalMaintenance|null;
  mandateResponses?:PersonalMandateResponses|null;
  artifacts?:PersonalArtifacts|null;
  attention?:PersonalAttention|null;
  productConnections?:PersonalProductConnections|null;
  connectionTrials?:PersonalConnectionTrials|null;
  connections?:PersonalConnections|null;
  saydo?:SaydoLocalServices|null;
  workspace?:PersonalWorkspace|null;
  onboarding?:PersonalOnboarding|null;
  rotation?:PersonalKeyRotationJournal|null;
  mcpIdentity:PersonalMcpIdentity|null;
  human:PersonalHumanRuntime|null;
  owner(): void; importer: PersonalImport | null; vault: PersonalVault | null; dispatch: PersonalDispatch | null; readJson(): Promise<unknown>; reply(status: number, body: unknown): void;
  exporter: PersonalExport | null;
  data: PersonalDataAccess | null; cases: PersonalCases | null; mandates: PersonalMandates | null;
  localUnlock: LocalUnlockService | null;
  attachments: PersonalAttachments | null; request: IncomingMessage; response: ServerResponse;
}): Promise<boolean> {
  if(!url.pathname.startsWith("/v3/owner/personal/"))return false;
  if (!personalHttpRoutes.some(route => route.method === method && route.url === url.pathname)) return false;
  context.owner();
  const vault = context.vault;
  if (!vault) throw new HttpError(503, "个人资料服务尚未就绪");
  const path = url.pathname.slice("/v3/owner/personal/".length);
  if(path==="tray-status") {
    if(url.search)throw new HttpError(400,"托盘摘要不接受查询字段");
    context.reply(200,personalTrayStatus(vault,context.workspace,context.mcpIdentity));return true;
  }
  if(path==="artifacts"){
   const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!context.response.writableFinished)abort();};
   context.request.once('aborted',abort);context.response.once('close',closed);if(context.request.aborted||context.response.destroyed)abort();
   try{return await personalArtifactsHttp(method,url,{...context,artifacts:context.artifacts??null,signal:controller.signal});}
   finally{context.request.removeListener('aborted',abort);context.response.removeListener('close',closed);}
  }
  if(path==='followup')return personalFollowupHttp(method,url,{...context,followups:context.followups??null});
  if(path==='backup')return personalBackupHttp(method,url,{...context,backup:context.backup??null,origin:typeof context.request.headers.origin==='string'?context.request.headers.origin:''});
  if(path==='maintenance')return personalMaintenanceHttp(method,url,{...context,maintenance:context.maintenance??null});
  if(path==='mandate-response'||path==='mandate-response-compile')return personalMandateResponseHttp(method,url,{...context,mandateResponses:context.mandateResponses??null});
  if(["attention-policy","attention-inbox","attention-review","attention-return"].includes(path))return personalAttentionHttp(method,url,{...context,attention:context.attention??null});
  if(path==="product-connections")return personalProductConnectionsHttp(method,url,{...context,products:context.productConnections??null});
  if(path==="openclaw-invocations")return personalOpenClawHttp(method,url,{...context,invocations:context.human?.openclaw?.invocations??null,managed:context.human?.openclaw?.managed??null});
  if(path==="opencode-invocations")return personalOpenCodeHttp(method,url,context);
  if(path==="acp-invocations")return personalAcpHttp(method,url,context);
  if(path==="claude-invocations")return personalClaudeHttp(method,url,context);
  if(path==="saydo-business"){context.response.setHeader("Cache-Control","no-store");if(!context.saydo?.business)throw new HttpError(503,"本节点SayDo业务未配置");return personalSaydoBusinessHttp(method,url,{...context,business:context.saydo.business,vault});}
  if(path==="saydo-events"){context.response.setHeader("Cache-Control","no-store");if(!context.saydo?.events)throw new HttpError(503,"本节点事件接收未配置");return personalSaydoEventHttp(method,url,{...context,events:context.saydo.events,vault});}
  if(path==="connections/saydo"){context.response.setHeader("Cache-Control","no-store");if(!context.saydo)throw new HttpError(503,"此节点未配置本机SayDo受管接入");return personalSaydoHttp(method,url,{...context,...context.saydo});}
  if(path==="connections"){if(!context.connections)throw new HttpError(503,"本节点未配置受管连接 profile");return personalConnectionsHttp(method,url,{...context,connections:context.connections});}
  if(path==="onboarding"||path==="onboarding-trials")return personalOnboardingHttp(method,url,{...context,onboarding:context.onboarding??null});
  if(path==="workspace-history"||path==="workspace-pending")return personalWorkspaceHttp(method,url,{...context,workspace:context.workspace??null});
  if(path==="key-rotation"){if(!context.rotation||!context.attachments)throw new HttpError(503,"密钥轮换服务尚未就绪");return personalKeyRotationHttp(method,url,{...context,rotation:context.rotation,attachmentRoot:context.attachments.rootDirectory});}
  if(["mcp-installations","mcp-families","mcp-authorization-requests","mcp-authorization-actions"].includes(path)){if(!context.mcpIdentity)throw new HttpError(503,"本节点未配置MCP安装授权");return personalMcpOwnerHttp(method,url,{...context,identity:context.mcpIdentity});}
  if(["native-status","native-status-compile","native-status-reconcile"].includes(path))return personalNativeStatusHttp(method,url,context);
  if(["human-draft","decision-auth","human-requests","human-history","human-version","human-sources","human-actions","decision-session"].includes(path))return personalHumanHttp(method,url,context);
  if(["candidate-permissions", "data-grants", "data-contexts", "data-record-options", "data-grant-list", "data-grant-budget", "data-grant-history", "data-grant-version", "data-context-list", "data-context-receipt", "data-principals"].includes(path)){if(!context.data||!context.dispatch)throw new HttpError(503,"资料授权服务未就绪");return personalDataHttp(method,url,{...context,data:context.data,dispatch:context.dispatch});}
  if (["mandates","mandate-actions","mandate-history","mandate-version","mandate-budget","mandate-preview"].includes(path)) return personalMandateHttp(method,url,context);
  if (["cases", "case-actions", "case-history", "case-version", "case-obligations", "case-obligation-actions", "case-obligation-history", "case-obligation-version"].includes(path)) return personalCaseHttp(method,url,context);
  if (["attachments", "attachment-content", "attachment-actions", "attachment-links"].includes(path)) return personalAttachmentHttp(method, url, context);
  if (path === "export-content") return personalExportHttp(url, context);
  if (path === "local-unlock") {
    const service = context.localUnlock;
    if (!service) throw new HttpError(503, "本机解锁服务尚未就绪");
    if (method === "POST") {
      const body = requireObject(await context.readJson());
      assertOnlyKeys(body, ["action", "expectedRevision", "expectedVaultGeneration", "expectedNodeId"]);
      if (body.action !== "enable" && body.action !== "use" && body.action !== "revoke") throw new HttpError(400, "未知本机解锁操作");
      for (const key of ["expectedRevision", "expectedVaultGeneration"] as const) {
        if (!Number.isSafeInteger(body[key]) || (body[key] as number) < 0) throw new HttpError(400, `${key} 无效`);
      }
      const expectedNodeId = requireText(body.expectedNodeId, "expectedNodeId", 200);
      const controller = new AbortController(), abort = () => controller.abort();
      const closed = () => { if (!context.response.writableFinished) abort(); };
      context.request.once("aborted", abort); context.response.once("close", closed);
      if (context.request.aborted || context.response.destroyed) abort();
      try {
        await service[body.action](body.expectedRevision as number, body.expectedVaultGeneration as number, expectedNodeId, controller.signal);
        if (!controller.signal.aborted && !context.response.destroyed) context.reply(200, service.status());
      } catch (error) { if (!controller.signal.aborted && !context.response.destroyed) throw error; }
      finally { context.request.removeListener("aborted", abort); context.response.removeListener("close", closed); }
      return true;
    }
    context.reply(200, service.status());
    return true;
  }
  if (path === "search-index") {
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["action", "spaceId"]);
    if (body.action !== "rebuild") throw new HttpError(400, "未知索引操作");
    context.reply(200, vault.rebuildRecordSearch(requireText(body.spaceId, "spaceId", 200)));
    return true;
  }
  if (path === "import") {
    if (!context.importer) throw new HttpError(503,"导入服务尚未就绪");
    const body=requireObject(await context.readJson());
    assertOnlyKeys(body,["action","input","binding"]);
    if (body.action !== "prepare" && body.action !== "commit") throw new HttpError(400,"未知导入操作");
    try {
      context.reply(body.action === "prepare" ? 200 : 201, body.action === "prepare"
        ? context.importer.prepare(body.input)
        : context.importer.commit(body.input,requireObject(body.binding) as unknown as PersonalImportBinding));
    } catch (error) {
      if (!(error instanceof PersonalImportError)) throw error;
      context.reply(body.action === "prepare" ? 200 : 409,error.report);
    }
    return true;
  }
  if (path === "dispatches" || path === "dispatch-grants") {
    if (!context.dispatch) throw new HttpError(503, "出站账本尚未就绪");
    if (method === "GET") {
      const id = url.searchParams.get("id");
      context.reply(200, id ? context.dispatch.inspect(id) : { dispatches: context.dispatch.pending(100), executionConnected: false });
      return true;
    }
    const body = requireObject(await context.readJson());
    if (path === "dispatch-grants") {
      if (body.action === "revoke") {
        assertOnlyKeys(body, ["action", "id", "revision", "expected"]);
        context.reply(200, context.dispatch.revokeOwnerGrant(requireText(body.id,"id",128), body.revision as number, parsePersonalWriteBoundary(body.expected)));
      } else if (body.action === "create") {
        assertOnlyKeys(body, ["action", "grant", "expected"]);
        const grant = requireObject(body.grant);
        assertOnlyKeys(grant, ["hostId","connectionId","sessionId","nativeRequestId","spaceId","purpose","recordIds","parameterDigest","expiresAt","maxCalls","maxCostMicros","costUnit","caseBinding","mandateBinding","dataBinding"]);
        context.reply(201, context.dispatch.createOwnerGrant(grant as unknown as DispatchGrantInput, parsePersonalWriteBoundary(body.expected)));
      } else throw new HttpError(400,"未知授权操作");
    } else if (body.action === "cancel") {
      assertOnlyKeys(body,["action","id","revision","expected"]);
      context.reply(200,context.dispatch.cancelOwner(requireText(body.id,"id",128),body.revision as number, parsePersonalWriteBoundary(body.expected)));
    } else if (body.action === "enqueue") {
      assertOnlyKeys(body,["action","intent","expected"]);
      const intent=requireObject(body.intent);
      assertOnlyKeys(intent,["id","grantId","grantRevision","hostId","connectionId","sessionId","nativeRequestId","recordRevisions","expiresAt","maxCostMicros","payload"]);
      context.reply(202,context.dispatch.enqueueOwner(intent as unknown as DispatchInput, parsePersonalWriteBoundary(body.expected)));
    } else throw new HttpError(400,"未知出站操作");
    return true;
  }
  if (method === "GET") {
    if (path === "vault") context.reply(200, vault.status());
    else if (path === "spaces") context.reply(200, { spaces: vault.spaces() });
    else {
      const spaceId = url.searchParams.get("spaceId");
      if (!spaceId) throw new HttpError(400, "请选择个人空间");
      if (path === "records") context.reply(200, { records: vault.records(spaceId, url.searchParams.get("query") ?? "", true) });
      else if (path === "record-search") {
        const limit = url.searchParams.get("limit") ?? "20";
        const inactive = url.searchParams.get("includeInactive") ?? "true";
        if (!/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50) throw new HttpError(400, "limit 无效");
        if (inactive !== "true" && inactive !== "false") throw new HttpError(400, "includeInactive 无效");
        const cursor = url.searchParams.get("cursor");
        context.reply(200, vault.searchRecords({ spaceId, query: url.searchParams.get("query") ?? "", limit: Number(limit),
          includeInactive: inactive === "true", ...(cursor === null ? {} : { cursor }) }));
      }
      else if (path === "record-history" || path === "record-version") {
        const id = requireText(url.searchParams.get("id"), "id", 200);
        const positiveInteger = (name: string, fallback?: number): number => {
          const value = url.searchParams.get(name);
          if (value === null && fallback !== undefined) return fallback;
          if (!value || !/^[1-9][0-9]{0,15}$/.test(value) || !Number.isSafeInteger(Number(value))) throw new HttpError(400, `${name} 无效`);
          return Number(value);
        };
        context.reply(200, path === "record-history"
          ? vault.recordHistory(spaceId, id, positiveInteger("limit", 20), url.searchParams.get("cursor") ?? undefined)
          : vault.recordVersion(spaceId, id, positiveInteger("revision")));
      }
      else if (path === "export") context.reply(200, vault.exportSpace(spaceId));
      else context.reply(200, { records: vault.contextPreview(spaceId, url.searchParams.get("purpose") ?? "", url.searchParams.get("caseId")), disclosure: false });
    }
    return true;
  }
  const body = requireObject(await context.readJson());
  if (path === "vault") {
    assertOnlyKeys(body, body.action==="accept-restore"?["action","passphrase","expected"]:["action", "passphrase"]);
    if (body.action === "lock") context.reply(200, vault.lock());
    else if(body.action==="accept-restore"){
      if(!context.backup)throw new HttpError(503,"请先配置本机备份与恢复服务");
      context.reply(200,await context.backup.acceptRestore(requireText(body.passphrase,"passphrase",1024),parsePersonalWriteBoundary(body.expected)));
    }
    else if (body.action === "initialize" || body.action === "unlock") {
      const passphrase = requireText(body.passphrase, "passphrase", 1024);
      context.reply(200, body.action === "initialize" ? await vault.initialize(passphrase) : await vault.unlock(passphrase));
    } else throw new HttpError(400, "未知资料库操作");
  } else if (path === "spaces") {
    assertOnlyKeys(body, ["name", "expected"]);
    context.reply(201, vault.createOwnerSpace(requireText(body.name, "name", 100), parsePersonalWriteBoundary(body.expected)));
  } else if (path === "records") {
    assertOnlyKeys(body, ["record", "edit", "expected"]);
    const expected = parsePersonalWriteBoundary(body.expected);
    const record = requireObject(body.record);
    assertOnlyKeys(record, ["spaceId", "kind", "semanticKey", "text", "source", "purposes", "validUntil", "caseId"]);
    const source = requireObject(record.source);
    assertOnlyKeys(source, ["namespace", "eventId", "revision", "actor", "derivedFrom"]);
    let edit: { id: string; revision: number } | undefined;
    if (body.edit !== undefined) {
      const raw = requireObject(body.edit); assertOnlyKeys(raw, ["id", "revision"]);
      if (!Number.isSafeInteger(raw.revision) || (raw.revision as number) < 1) throw new HttpError(400, "revision 无效");
      edit = { id: requireText(raw.id, "id", 200), revision: raw.revision as number };
    }
    context.reply(edit ? 200 : 201, vault.saveOwnerRecord(record as unknown as PersonalRecordInput, expected, edit));
  } else {
    assertOnlyKeys(body, ["action", "spaceId", "id", "revision", "expected"]);
    const expected = parsePersonalWriteBoundary(body.expected);
    const spaceId = requireText(body.spaceId, "spaceId", 200), id = requireText(body.id, "id", 200);
    if (!Number.isSafeInteger(body.revision) || (body.revision as number) < 1) throw new HttpError(400, "revision 无效");
    if (body.action === "delete") context.reply(200, vault.deleteOwnerRecord(spaceId, id, body.revision as number, expected));
    else if (body.action === "confirm") context.reply(200, vault.confirmOwnerRecord(spaceId, id, body.revision as number, expected));
    else throw new HttpError(400, "未知资料操作");
  }
  return true;
}
