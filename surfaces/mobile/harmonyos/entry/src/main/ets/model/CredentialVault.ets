import { asset } from '@kit.AssetStoreKit';
import { util } from '@kit.ArkTS';
export interface DeviceCredentials { endpoint: string; deviceId: string; token: string; bindingId?: string; }
export class CredentialVault {
  private name: string;
  constructor(name: string = 'octoooo-device-binding-v1') { this.name = name; }
  private alias(): Uint8Array { return new util.TextEncoder().encodeInto(this.name); }
  save(value: DeviceCredentials): void {
    const attrs: asset.AssetMap = new Map();
    attrs.set(asset.Tag.ALIAS, this.alias());
    attrs.set(asset.Tag.SECRET, new util.TextEncoder().encodeInto(JSON.stringify(value)));
    attrs.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_UNLOCKED);
    attrs.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
    attrs.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
    asset.addSync(attrs);
  }
  load(): DeviceCredentials | null {
    const query: asset.AssetMap = new Map();
    query.set(asset.Tag.ALIAS, this.alias()); query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    const result = asset.querySync(query);
    if (result.length === 0) return null;
    const secret = result[0].get(asset.Tag.SECRET) as Uint8Array;
    const value = JSON.parse(new util.TextDecoder('utf-8').decodeToString(secret)) as DeviceCredentials;
    if (value.bindingId === undefined || value.bindingId.length === 0) { value.bindingId = util.generateRandomUUID(true); this.save(value); }
    return value;
  }
  clear(): void { const query: asset.AssetMap = new Map(); query.set(asset.Tag.ALIAS, this.alias()); asset.removeSync(query); }
}
