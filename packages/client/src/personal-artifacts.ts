interface ArtifactTransport {
  request<T>(path: string, options?: RequestInit): Promise<T>;
  media(path: string, options: { type: "application/octet-stream"; maxBytes: number; signal?: AbortSignal }): Promise<Blob>;
}

export interface DeviceArtifactReference {
  grantId: string; grantRevision: number; spaceId: string; caseId: string | null; artifactId: string; versionId: string;
  sha256: string; title: string; fileName: string; mimeType: string; byteLength: number; expiresAt: number;
  sourceKind: "owner_import" | "agent_output"; sourceControl: "verified" | "unverified";
}
function identity(ref: DeviceArtifactReference): string {
  return JSON.stringify([ref.grantId, ref.grantRevision, ref.spaceId, ref.caseId, ref.artifactId, ref.versionId, ref.sha256,
    ref.title, ref.fileName, ref.mimeType, ref.byteLength, ref.expiresAt, ref.sourceKind, ref.sourceControl]);
}
export class PersonalArtifactClient {
  constructor(private readonly device: ArtifactTransport) {}
  async catalog(signal?: AbortSignal): Promise<DeviceArtifactReference[]> {
    const result = await this.device.request<{ version: 1; artifacts: DeviceArtifactReference[] }>("/v3/device/personal/artifacts", { ...(signal ? { signal } : {}) });
    if (!Array.isArray(result.artifacts) || new Set(result.artifacts.map(r => r.grantId)).size !== result.artifacts.length) throw new Error("成果授权目录不匹配。");
    return result.artifacts;
  }
  async content(ref: DeviceArtifactReference, signal: AbortSignal): Promise<Blob> {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(ref.grantId)) throw new Error("成果引用无效。");
    const path = `/v3/device/personal/artifacts?grantId=${ref.grantId}`;
    const check = async () => {
      const current = await this.device.request<DeviceArtifactReference>(path, { signal });
      if (signal.aborted || current.expiresAt <= Date.now() || identity(current) !== identity(ref)) throw new Error("原成果版本或读取许可已变化，未展开内容。");
    };
    await check();
    const blob = await this.device.media(`${path}&content=1`, { type: "application/octet-stream", maxBytes: ref.byteLength, signal });
    const bytes = await blob.arrayBuffer();
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
    if (bytes.byteLength !== ref.byteLength || hash !== ref.sha256) throw new Error("成果内容与这个固定版本不匹配。");
    await check();
    return new Blob([bytes], { type: ref.mimeType });
  }
}
