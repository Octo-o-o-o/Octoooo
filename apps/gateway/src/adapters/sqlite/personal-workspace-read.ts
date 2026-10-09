import {timingSafeEqual} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalVault} from "./personal-vault.js";
import {ClientError} from "../../modules/shared/client-error.js";

export interface WorkspaceReadScope {
  nodeId: string;
  ownerId: string;
  spaceId: string;
  authorityEpoch: number;
  vaultGeneration: number;
  restrictionSequence: number;
  sequence: number;
}

/** Entire callback is synchronous and read-only. Never use this scope as write authority. */
export class PersonalWorkspaceRead {
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault) {
    if (!vault.usesDatabase(db)) throw new Error("Workspace read must share vault database");
  }

  private scope(spaceId: string): WorkspaceReadScope {
    const status = this.vault.attachmentScope(spaceId);
    if (status.state !== "unlocked" || !status.nodeId || !status.ownerId)
      throw new ClientError("请先解锁个人资料库", 423);
    const row = this.db.prepare("SELECT sequence FROM personal_workspace_state WHERE singleton=1").get() as {sequence:number} | undefined;
    if (!row || !Number.isSafeInteger(row.sequence) || row.sequence < 0)
      throw new ClientError("工作空间读取水位损坏", 422);
    return {nodeId:status.nodeId,ownerId:status.ownerId,spaceId,authorityEpoch:status.authorityEpoch,
      vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence,sequence:row.sequence};
  }

  read<T>(spaceId: string, callback: (scope: WorkspaceReadScope) => T): T {
    if (this.db.inTransaction) throw new ClientError("不能读取未提交的工作空间", 409);
    return this.db.transaction(() => {
      const scope = this.scope(spaceId), result = callback(scope);
      if (result && typeof result === "object" && "then" in result)
        throw new Error("Workspace read transaction cannot await");
      if (JSON.stringify(scope) !== JSON.stringify(this.scope(spaceId)))
        throw new ClientError("工作空间在读取期间已变化，请重新读取", 409);
      return result;
    }).deferred();
  }

  encode(scope: WorkspaceReadScope, purpose: "history" | "pending", limit: number, position: number | string): string {
    const body = Buffer.from(JSON.stringify(["workspace-page-v1",purpose,scope,limit,position])).toString("base64url");
    return `${body}.${this.vault.attachmentCursor(`workspace-page-v1:${body}`)}`;
  }

  decode(scope: WorkspaceReadScope, purpose: "history" | "pending", limit: number,
    cursor: string | undefined, initial: number | string): number | string {
    if (cursor === undefined) return initial;
    if (typeof cursor !== "string" || cursor.length > 4096 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor))
      throw new ClientError("工作空间游标无效", 409);
    const [body, signature] = cursor.split(".") as [string,string];
    const expected = this.vault.attachmentCursor(`workspace-page-v1:${body}`);
    if (!timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(expected,"hex")))
      throw new ClientError("工作空间游标失效", 409);
    let parsed: unknown;
    try { parsed = JSON.parse(Buffer.from(body,"base64url").toString("utf8")); }
    catch { throw new ClientError("工作空间游标无效", 409); }
    if (!Array.isArray(parsed) || parsed.length !== 5 || parsed[0] !== "workspace-page-v1" || parsed[1] !== purpose ||
      JSON.stringify(parsed[2]) !== JSON.stringify(scope) || parsed[3] !== limit || typeof parsed[4] !== typeof initial ||
      (typeof initial === "number" && (!Number.isSafeInteger(parsed[4]) || parsed[4] < 1)) ||
      (typeof initial === "string" && (parsed[4].length > 200 || parsed[4].includes("\0"))))
      throw new ClientError("工作空间已变化，请重新读取", 409);
    return parsed[4] as number | string;
  }
}
