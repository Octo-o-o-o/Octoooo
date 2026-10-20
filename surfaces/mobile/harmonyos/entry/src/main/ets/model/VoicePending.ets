import { asset } from '@kit.AssetStoreKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';

export interface VoiceRequest {
  request_id: string;
  text: string;
  session_id?: string;
  project_id?: string;
  workspace_revision?: string;
}
export interface PendingVoiceRequest { version: number; bindingId: string; targetLabel: string; body: VoiceRequest; }
interface PendingManifest { storage: number; id: string; parts: number; bytes: number; }

/** One immutable unknown request, protected by the OS credential store. A
 * different binding or new request cannot overwrite an unresolved submission. */
export class VoicePendingStore {
  private root: string = 'anyvia-project-voice-pending-v1';
  private read(name: string): Uint8Array | null {
    const query: asset.AssetMap = new Map();
    query.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto(name)); query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    let rows: Array<asset.AssetMap>;
    try { rows = asset.querySync(query); }
    catch (error) {
      if ((error as BusinessError).code === asset.ErrorCode.NOT_FOUND) return null;
      throw new Error('原提交记录暂不可读取；不会覆盖记录');
    }
    if (rows.length === 0) return null;
    return rows[0].get(asset.Tag.SECRET) as Uint8Array;
  }
  private put(name: string, secret: Uint8Array): void {
    const attrs: asset.AssetMap = new Map();
    attrs.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto(name)); attrs.set(asset.Tag.SECRET, secret);
    attrs.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_UNLOCKED); attrs.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
    attrs.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.THROW_ERROR);
    asset.addSync(attrs);
  }
  private remove(name: string): void {
    const query: asset.AssetMap = new Map(); query.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto(name)); asset.removeSync(query);
  }
  private manifest(): PendingManifest | null {
    const secret = this.read(this.root); if (secret === null) return null;
    const value = JSON.parse(new util.TextDecoder('utf-8').decodeToString(secret)) as PendingManifest;
    if (value.storage !== 2 || typeof value.id !== 'string' || !/^[a-fA-F0-9-]{36}$/.test(value.id) ||
      !Number.isInteger(value.parts) || value.parts < 1 || value.parts > 32 || !Number.isInteger(value.bytes) || value.bytes < 1 || value.bytes > 32768 || value.parts !== Math.ceil(value.bytes / 1024)) throw new Error('原提交标记无效；记录已保留');
    return value;
  }
  load(): PendingVoiceRequest | null {
    const marker = this.manifest(); if (marker === null) return null;
    const bytes = new Uint8Array(marker.bytes);
    for (let i = 0; i < marker.parts; i++) {
      const part = this.read(`${this.root}:${marker.id}:${i}`);
      if (part === null || part.length !== Math.min(1024, marker.bytes - i * 1024)) throw new Error('原提交记录不完整；不会重新发送');
      bytes.set(part, i * 1024);
    }
    const raw = new util.TextDecoder('utf-8').decodeToString(bytes);
    const pending = JSON.parse(raw) as PendingVoiceRequest;
    if (pending.version !== 1 || typeof pending.bindingId !== 'string' || pending.bindingId.length === 0 || typeof pending.targetLabel !== 'string' ||
      typeof pending.body?.request_id !== 'string' || pending.body.request_id.length === 0 || typeof pending.body.text !== 'string' ||
      !((typeof pending.body.session_id === 'string' && pending.body.session_id.length > 0 && pending.body.project_id === undefined) ||
        (typeof pending.body.project_id === 'string' && pending.body.project_id.length > 0 && typeof pending.body.workspace_revision === 'string' && pending.body.session_id === undefined))) throw new Error('待核对提交记录无效；原记录已保留');
    return pending;
  }
  save(pending: PendingVoiceRequest): void {
    const existing = this.load();
    if (existing !== null) {
      if (JSON.stringify(existing) !== JSON.stringify(pending)) throw new Error('原提交尚待核对，不能覆盖');
      return;
    }
    const bytes = new util.TextEncoder().encodeInto(JSON.stringify(pending));
    if (bytes.length > 32768) throw new Error('提交记录过大');
    const marker: PendingManifest = { storage: 2, id: util.generateRandomUUID(true), parts: Math.ceil(bytes.length / 1024), bytes: bytes.length };
    let written: number = 0; let markerAttempted: boolean = false;
    try {
      for (let i = 0; i < marker.parts; i++) { this.put(`${this.root}:${marker.id}:${i}`, bytes.slice(i * 1024, (i + 1) * 1024)); written++; }
      // ASSET secrets are limited to 1 KiB. The small marker is committed last;
      // no network operation may start until every immutable part is durable.
      markerAttempted = true;
      this.put(this.root, new util.TextEncoder().encodeInto(JSON.stringify(marker)));
    } catch (error) {
      // An uncertain marker write might already be committed. Preserve its
      // parts for reconciliation rather than damaging the original request.
      if (!markerAttempted) for (let i = 0; i < written; i++) { try { this.remove(`${this.root}:${marker.id}:${i}`); } catch (_) {} }
      throw new Error('原提交未能安全保存；没有发送');
    }
  }
  clear(expected: PendingVoiceRequest): void {
    const current = this.load(); if (current === null) return;
    if (JSON.stringify(current) !== JSON.stringify(expected)) throw new Error('待核对记录已变化');
    const marker = this.manifest(); if (marker === null) return;
    this.remove(this.root);
    for (let i = 0; i < marker.parts; i++) { try { this.remove(`${this.root}:${marker.id}:${i}`); } catch (_) {} }
  }
}
