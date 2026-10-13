import type { PersonalInputClient, PersonalInputPermission, PersonalInputSubmission, PersonalInputReceipt } from "@anyvia/client";
import type { EncryptedDrafts, OpenDraft, DraftSaveResult } from "../shared/encrypted-drafts.js";

export interface PersonalOutboxValue {
  version: 1;
  text: string;
  permission: PersonalInputPermission;
  submission: PersonalInputSubmission | null;
  receipt: PersonalInputReceipt | null;
  state: "draft" | "unknown" | "receipt";
}
export type PersonalOutboxDraft = OpenDraft & { payload: PersonalOutboxValue };

/** The binding digest partitions local ciphertext; it is never an authorization credential. */
export async function deviceDraftBinding(binding: string): Promise<string> {
  const bytes = new TextEncoder().encode(binding);
  try { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join(""); }
  finally { bytes.fill(0); }
}

export class PersonalOutbox {
  constructor(readonly store: EncryptedDrafts, private readonly input: PersonalInputClient) {}
  async read(id: string, spaceId: string): Promise<PersonalOutboxDraft> {
    const row = await this.store.read(id, spaceId, "input"), p = row.payload as Partial<PersonalOutboxValue> | null;
    if (!p || p.version !== 1 || typeof p.text !== "string" || !p.permission || p.permission.spaceId !== spaceId
      || p.permission.expected.nodeId !== this.store.scope.nodeId || !["draft", "unknown", "receipt"].includes(p.state ?? "")
      || (p.state === "draft" ? p.submission !== null : !p.submission)
      || (p.submission && (p.submission.text !== p.text || p.submission.draftId !== (row.branchOf ?? row.id) || p.submission.permissionId !== p.permission.id)))
      throw new Error("这份草稿不是当前设备的个人输入，未恢复或发送。");
    return row as PersonalOutboxDraft;
  }
  async save(id: string, revision: number, text: string, permission: PersonalInputPermission): Promise<DraftSaveResult> {
    if (permission.expected.nodeId !== this.store.scope.nodeId) throw new Error("节点已变化，未保存到其他身份。");
    if (revision > 0 && (await this.read(id, permission.spaceId)).payload.state !== "draft") throw new Error("原请求正在核对，不能改写正文。");
    return this.store.save({ id, expectedRevision: revision, spaceId: permission.spaceId, kind: "input", target: { kind: "none" },
      payload: { version: 1, text, permission, submission: null, receipt: null, state: "draft" } satisfies PersonalOutboxValue });
  }
  async submit(row: PersonalOutboxDraft, signal?: AbortSignal): Promise<PersonalOutboxDraft> {
    if (row.branchOf || row.payload.state !== "draft") throw new Error("请先处理冲突；已发送请求只能核对原回执。");
    const p = row.payload, submission = this.input.prepare(p.permission, { id: row.id, revision: row.revision, text: p.text });
    // Strict durable commit BEFORE dispatch. A crash at any later point restores status-only reconciliation.
    const pending: PersonalOutboxValue = { ...p, submission, receipt: null, state: "unknown" };
    const saved = await this.store.save({ id: row.id, expectedRevision: row.revision, spaceId: row.spaceId, kind: "input", target: row.target, payload: pending });
    if (saved.state !== "saved") throw new Error("草稿在另一页面发生变化，两份内容已保留；没有发送。");
    const current = await this.read(row.id, row.spaceId);
    // Lock or disposal between persistence and this point prevents the network operation.
    if (!(await this.store.status()).unlocked) throw new Error("草稿已锁定；未开始派发，请解锁后核对。");
    signal?.throwIfAborted();
    const receipt = await this.input.submit(submission, p.permission, signal);
    return this.saveReceipt(current, receipt);
  }
  async reconcile(row: PersonalOutboxDraft, signal?: AbortSignal): Promise<PersonalOutboxDraft> {
    if (!row.payload.submission) throw new Error("这份草稿尚无原请求。");
    if (!(await this.store.status()).unlocked) throw new Error("请先解锁原草稿。");
    const receipt = await this.input.status(row.payload.submission, row.payload.permission.expected, signal);
    return this.saveReceipt(row, receipt);
  }
  private async saveReceipt(row: PersonalOutboxDraft, receipt: PersonalInputReceipt): Promise<PersonalOutboxDraft> {
    const saved = await this.store.save({ id: row.id, expectedRevision: row.revision, spaceId: row.spaceId, kind: "input", target: row.target,
      payload: { ...row.payload, receipt, state: "receipt" } satisfies PersonalOutboxValue });
    if (saved.state !== "saved") throw new Error("回执已保留为冲突副本，请重新读取原请求；未重发。");
    return this.read(row.id, row.spaceId);
  }
}
