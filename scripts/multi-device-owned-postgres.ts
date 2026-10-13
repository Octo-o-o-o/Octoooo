import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFileSync, openSync, fstatSync, readFileSync, closeSync, fsyncSync, renameSync, lstatSync, constants } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const exec = promisify(execFile);
/** Each fixture owns one explicitly named, labelled volume. Recovery never
 * guesses ownership from age, image, an empty reference list or a name prefix. */
export class OwnedPostgresResources {
  readonly volume: string;
  private containerId: string | null = null;
  private volumeCreated = false;
  private creationAttempted = false;
  private launchAttempted = false;
  private closing: Promise<void> | undefined;
  constructor(readonly name: string, private readonly output: string, restoring = false) {
    if (!/^anyvia-md-(?:load|pg)-[a-f0-9]{12}$/.test(name)) throw new Error("FIXTURE_ID_INVALID");
    const stat = lstatSync(output); if (!stat.isDirectory() || stat.isSymbolicLink() || process.platform !== "win32" && (stat.uid !== process.getuid?.() || stat.mode & 0o077)) throw new Error("FIXTURE_RECOVERY_NOT_PRIVATE");
    this.volume = `${name}-pgdata`; if (!restoring) this.record("planned");
  }
  static restore(output: string): OwnedPostgresResources {
    const fd = openSync(join(output, "recovery.json"), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 8192 || process.platform !== "win32" && ((stat.mode & 0o077) || stat.uid !== process.getuid?.())) throw new Error("FIXTURE_RECOVERY_NOT_PRIVATE");
      const record = JSON.parse(readFileSync(fd, "utf8")); const resources = new OwnedPostgresResources(record.name, output, true);
      if (record.format !== "anyvia.local-postgres.resources/1" || record.label !== `anyvia.task=${resources.name}` || record.volume_ids?.length !== 1 || record.volume_ids[0] !== resources.volume || record.container_id !== null && !/^[a-f0-9]{64}$/.test(record.container_id) || [record.creation_attempted, record.launch_attempted, record.volume_created].some(value => typeof value !== "boolean")) throw new Error("FIXTURE_RECOVERY_INVALID");
      resources.containerId = record.container_id; resources.creationAttempted = record.creation_attempted; resources.launchAttempted = record.launch_attempted; resources.volumeCreated = record.volume_created; return resources;
    } finally { closeSync(fd); }
  }
  mountArgs(): string[] { return ["--mount", `type=volume,source=${this.volume},target=/var/lib/postgresql/data`]; }
  private record(state: string, residual: string[] = []): void {
    const temporary = join(this.output, `.recovery-${randomBytes(8).toString("hex")}`);
    const fd = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
    try { writeFileSync(fd, JSON.stringify({ format: "anyvia.local-postgres.resources/1", name: this.name, label: `anyvia.task=${this.name}`, container_id: this.containerId, volume_ids: [this.volume], creation_attempted: this.creationAttempted, launch_attempted: this.launchAttempted, volume_created: this.volumeCreated, image: "postgres:17.11-alpine", state, residual_resources: residual }, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, join(this.output, "recovery.json"));
    if (process.platform !== "win32") { const directory = openSync(this.output, constants.O_RDONLY); try { fsyncSync(directory); } finally { closeSync(directory); } }
  }
  async prepare(): Promise<void> {
    if (await this.container()) throw new Error("FIXTURE_CONTAINER_ALREADY_EXISTS");
    const existing = await exec("docker", ["volume", "ls", "--filter", `name=^${this.volume}$`, "--format", "{{.Name}}"], { timeout: 10000 });
    if (existing.stdout.trim()) throw new Error("FIXTURE_VOLUME_ALREADY_EXISTS");
    this.creationAttempted = true;
    this.record("volume_creating");
    await exec("docker", ["volume", "create", "--label", `anyvia.task=${this.name}`, "--label", "anyvia.resource=postgres-fixture", this.volume], { timeout: 15000 });
    this.volumeCreated = true; this.record("volume_created");
  }
  launching(): void { if (!this.volumeCreated) throw new Error("FIXTURE_VOLUME_NOT_READY"); this.launchAttempted = true; this.record("launching"); }
  async capture(): Promise<void> {
    const found = await this.container();
    if (!found || found.task !== this.name || !/^[a-f0-9]{64}$/.test(found.id) || found.volumes.length !== 1 || found.volumes[0] !== this.volume) throw new Error("FIXTURE_CONTAINER_OWNERSHIP_UNVERIFIED");
    this.containerId = found.id; this.record("running");
  }
  private async container(): Promise<{ id: string; task: string; volumes: string[] } | null> {
    const present = (await exec("docker", ["ps", "-a", "--filter", `name=^/${this.name}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim();
    if (!present) return null;
    const json = (await exec("docker", ["inspect", this.name, "--format", '{"id":{{json .Id}},"task":{{json (index .Config.Labels "anyvia.task")}},"mounts":{{json .Mounts}}}'], { timeout: 10000 })).stdout;
    const value = JSON.parse(json) as { id: string; task: string; mounts: Array<{ Type: string; Name: string }> };
    return { id: value.id, task: value.task, volumes: value.mounts.filter(m => m.Type === "volume").map(m => m.Name) };
  }
  async close(): Promise<void> { this.closing ??= this.cleanup().catch(error => { this.closing = undefined; throw error; }); return this.closing; }
  private async cleanup(): Promise<void> {
    const residual = [this.name, this.volume]; this.record("cleanup_pending", residual);
    try {
      const container = await this.container();
      if (container) {
        if (!this.launchAttempted || container.task !== this.name || this.containerId && container.id !== this.containerId || container.volumes.some(name => name !== this.volume)) throw new Error("FIXTURE_CONTAINER_OWNERSHIP_UNVERIFIED");
        this.containerId ??= container.id;
        await exec("docker", ["rm", "-f", "-v", container.id], { timeout: 15000 });
      }
      if (await this.container()) throw new Error("FIXTURE_CONTAINER_STILL_PRESENT");
      residual.shift();
      const present = (await exec("docker", ["volume", "ls", "--filter", `name=^${this.volume}$`, "--format", "{{.Name}}"], { timeout: 10000 })).stdout.trim();
      if (present) {
        if (!this.creationAttempted) throw new Error("FIXTURE_VOLUME_OWNERSHIP_UNVERIFIED");
        const label = (await exec("docker", ["volume", "inspect", this.volume, "--format", '{{index .Labels "anyvia.task"}}'], { timeout: 10000 })).stdout.trim();
        if (label !== this.name) throw new Error("FIXTURE_VOLUME_OWNERSHIP_UNVERIFIED");
        const refs = (await exec("docker", ["ps", "-a", "--filter", `volume=${this.volume}`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim();
        if (refs) throw new Error("FIXTURE_VOLUME_HAS_OTHER_REFERENCES");
        // No force: Docker's own reference check closes the inspect/delete race.
        await exec("docker", ["volume", "rm", this.volume], { timeout: 15000 });
      }
      const remaining = (await exec("docker", ["volume", "ls", "--filter", `name=^${this.volume}$`, "--format", "{{.Name}}"], { timeout: 10000 })).stdout.trim();
      if (remaining) throw new Error("FIXTURE_VOLUME_STILL_PRESENT");
      residual.pop(); this.record("cleaned", residual);
    } catch (error) { this.record("cleanup_failed", residual); throw error; }
  }
}
