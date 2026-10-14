import { ExecutionSnapshotAssembler } from "@anyvia/client/execution";
import { canonicalHost, decimal, HostError, type SnapshotPage, type TaskProjection } from "@anyvia/contracts/host";

export interface ProjectionState { stream: string; generation: string; authority: string; cursor: string; items: TaskProjection[] }
type Request = <T>(path: string, body?: unknown) => Promise<T>;
async function validDigest(page: SnapshotPage<TaskProjection>): Promise<boolean> {
  const bytes = new TextEncoder().encode(canonicalHost(page.items)), digest = await crypto.subtle.digest("SHA-256", bytes);
  return page.digest === `sha256:${Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("")}`;
}
async function snapshot(request: Request): Promise<ProjectionState> {
  const header = await request<{ snapshot_id: string; pages: number }>("snapshots", { view: "recent" });
  if (!Number.isSafeInteger(header.pages) || header.pages < 1 || header.pages > 1000) throw new HostError("INVALID_REQUEST");
  const assembler = new ExecutionSnapshotAssembler<TaskProjection>(); let last: SnapshotPage<TaskProjection> | undefined;
  for (let offset = 0; offset < header.pages; offset += 8) {
    const pages = await Promise.all(Array.from({ length: Math.min(8, header.pages - offset) }, (_, index) => request<SnapshotPage<TaskProjection>>(`snapshots/${encodeURIComponent(header.snapshot_id)}/pages/${offset + index}`)));
    for (const page of pages) { if (page.snapshot_id !== header.snapshot_id || !await validDigest(page)) throw new HostError("IDEMPOTENCY_CONFLICT"); assembler.accept(page, () => true); last = page; }
  }
  if (!last) throw new HostError("INVALID_REQUEST");
  return { stream: last.stream_id, generation: last.authorization_generation, authority: last.authority_id, cursor: last.base_seq, items: [...assembler.value()] };
}
/** Return a complete replacement; callers install it only for the current login/request generation. */
export async function loadProjection(request: Request, prior: ProjectionState | null, force: boolean): Promise<ProjectionState> {
  if (!prior || force) return snapshot(request);
  try {
    let position = BigInt(decimal(prior.cursor)); const items = new Map(prior.items.map(item => [item.id, item])), inserted: string[] = [];
    // A full page is a continuation, not a reason to wait another polling
    // interval. Drain bounded consecutive pages with fresh server authorization
    // on every request; install only the complete validated replacement.
    for (let page = 0; page < 8; page++) {
    const batch = await request<{ events: Array<{ position: string; kind: string; payload: unknown }>; next: string }>(`delta?stream=${encodeURIComponent(prior.stream)}&generation=${encodeURIComponent(prior.generation)}&cursor=${position}`);
    if (!Array.isArray(batch.events) || batch.events.length > 100) throw new HostError("INVALID_REQUEST");
    for (const event of batch.events) {
      if (BigInt(decimal(event.position)) !== ++position) throw new HostError("CURSOR_EXPIRED");
      if (event.kind === "task.shared") return snapshot(request);
      const task = event.payload as TaskProjection;
      if (task && typeof task.id === "string" && typeof task.profile_id === "string" && typeof task.state === "string") { decimal(task.revision); const old = items.get(task.id); if (!old) inserted.push(task.id); if (!old || BigInt(task.revision) >= BigInt(old.revision)) items.set(task.id, task); }
    }
    if (BigInt(decimal(batch.next)) !== position) throw new HostError("CURSOR_EXPIRED");
    if (batch.events.length < 100) break;
    }
    // Snapshots arrive newest first. Put newly observed tasks ahead of that
    // history; updates retain their existing position and every item remains.
    const added = new Set(inserted);
    return { ...prior, cursor: position.toString(), items: [...inserted.reverse().map(id => items.get(id)!), ...[...items.values()].filter(item => !added.has(item.id))] };
  } catch (error) { if (error instanceof Error && error.message.includes("CURSOR_EXPIRED")) return snapshot(request); throw error; }
}
