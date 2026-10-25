import { randomUUID, randomBytes, createHash } from "node:crypto";
import { HOST_LIMITS, HostError, canonicalHost, closedObject, decimal, identifier, decodeHostStats, type HostStats, type HostHandshake, type ResourceVector } from "@anyvia/contracts/host";
import type { ExecutionDatabase, ReadSet, StoredEntity, TxScope } from "../ports/database.js";
import { ExecutionUnit, increment, member } from "../domain/transaction.js";
import { emptyResources, resources } from "../domain/policy.js";
import type {HostEnrollmentReceipt} from '@anyvia/contracts/host-enrollment';
import {hostEnrollmentNeedsReauthorization} from '../domain/host-enrollment.js';

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export interface HeartbeatRetirement { node: string; epoch: string; current_epoch: string; reason: "revoked" | "replaced"; revoked_at: number | null; decided_at: number }
export class HostDirectory {
  constructor(private readonly database: ExecutionDatabase) {}
  private run<T>(scope: TxScope, reads: ReadSet[], apply: (unit: ExecutionUnit) => T): Promise<T> { return this.database.transact(scope, { reads: [{ name: "tenant", table: "tenants", where: { id: scope.tenant } }, { name: "member", table: "memberships", where: { id: scope.actor } }, ...(scope.device ? [{ name: "device", table: "devices", where: { id: scope.device } } as ReadSet] : []), ...reads], apply: (rows, time) => { const unit = new ExecutionUnit(rows, scope, time); return { result: apply(unit), writes: unit.writes }; } }); }
  startPairing(scope: TxScope, keyThumbprint: string, os: string, arch: string): Promise<{ device_code: string; user_code: string; expires_in: number; interval: number }> {
    const deviceCode = randomBytes(32).toString("base64url"), userCode = randomBytes(6).toString("hex").toUpperCase();
    return this.run(scope, [], unit => { if (unit.one("tenant").status !== "active") throw new HostError("AUTH_REVOKED"); identifier(keyThumbprint); identifier(os); identifier(arch); unit.insert("pairings", { id: randomUUID(), revision: "1", device_code_digest: digest(deviceCode), user_code_digest: digest(userCode), state: "pending", key_thumbprint: keyThumbprint, os, arch, expires_at: unit.time + 600000, interval: 5000, last_poll: 0, owner_id: null, node_id: null }); return { device_code: deviceCode, user_code: userCode, expires_in: 600, interval: 5 }; });
  }
  /** Client-generated codes are signed by the same enrollment key. Retain
   * their digests and original operation identity; retries cannot mint a new
   * pending approval, renew its deadline or replace an accepted pairing. */
  startPairingDurable(scope:TxScope,input:{operationId:string;deviceCode:string;userCode:string;issuedAt:number;expiresAt:number;os:string;arch:string;actorId:string;deviceId:string;authorityId:string;authorityEpoch:string},keyThumbprint:string,payloadDigest:string,previous?:{operationId:string;payloadDigest:string}):Promise<HostEnrollmentReceipt>{
    input=structuredClone(input);identifier(input.operationId);identifier(input.os);identifier(input.arch);identifier(input.actorId);identifier(input.deviceId);identifier(input.authorityId);decimal(input.authorityEpoch);
    if(!/^[A-Za-z0-9_-]{43}$/.test(input.deviceCode)||!/^sha256:[0-9a-f]{64}$/.test(keyThumbprint)||!/^sha256:[0-9a-f]{64}$/.test(payloadDigest)||!/^[0-9A-F]{12}$/.test(input.userCode)||!Number.isSafeInteger(input.issuedAt)||!Number.isSafeInteger(input.expiresAt)||input.expiresAt<=input.issuedAt||input.expiresAt-input.issuedAt>600000)throw new HostError('INVALID_REQUEST');
    const id='pairing-v2:'+digest(canonicalHost([scope.tenant,input.operationId]));
    previous=previous?structuredClone(previous):undefined;
    if(previous&&(identifier(previous.operationId)===input.operationId||!/^sha256:[0-9a-f]{64}$/.test(previous.payloadDigest)))throw new HostError('INVALID_REQUEST');
    return this.run(scope,[{name:'original_pairing',table:'pairings',where:{id}},{name:'code_collision',table:'pairings',where:{user_code_digest:digest(input.userCode)}},...(previous?[{name:'previous_pairing',table:'pairings' as const,where:{id:'pairing-v2:'+digest(canonicalHost([scope.tenant,previous.operationId]))}}]:[])],unit=>{
      const tenant=unit.one('tenant');if(tenant.status!=='active'||tenant.quarantined!==false)throw new HostError('AUTH_REVOKED');
      const old=unit.list('original_pairing')[0],receipt=(expiresAt:number):HostEnrollmentReceipt=>({format:'anyvia.host.enrollment-receipt/2',operationId:input.operationId,deviceCode:input.deviceCode,userCode:input.userCode,keyThumbprint,expiresAt,intervalMs:5000});
      const predecessor=previous?unit.list('previous_pairing')[0]:undefined;
      if(previous){
        if(!predecessor)throw new HostError('DELIVERY_UNKNOWN');
        if(predecessor.enrollment_binding_version!==2||predecessor.payload_digest!==previous.payloadDigest||predecessor.key_thumbprint!==keyThumbprint||predecessor.requested_actor_id!==input.actorId||predecessor.requested_device_id!==input.deviceId||predecessor.authority_id!==input.authorityId||predecessor.authority_epoch!==input.authorityEpoch||predecessor.os!==input.os||predecessor.arch!==input.arch)throw new HostError('TARGET_CHANGED');
        if(predecessor.state!=='pending'||Number(predecessor.expires_at)>unit.time||predecessor.node_id!==null||predecessor.owner_id!==null||predecessor.certificate)throw new HostError('AUTH_REVOKED');
        if(predecessor.renewal_operation_id!==undefined&&predecessor.renewal_operation_id!==input.operationId)throw new HostError('IDEMPOTENCY_CONFLICT');
        if(predecessor.renewal_operation_id!==undefined&&!old||old&&predecessor.renewal_operation_id!==input.operationId)throw new HostError('RESTORE_QUARANTINED');
      }
      if(old){if(old.enrollment_binding_version!==2)throw new HostError('AUTH_REVOKED');if(old.payload_digest!==payloadDigest||old.key_thumbprint!==keyThumbprint||old.device_code_digest!==digest(input.deviceCode)||old.user_code_digest!==digest(input.userCode)||old.os!==input.os||old.arch!==input.arch||old.issued_at!==input.issuedAt||old.expires_at!==input.expiresAt||old.requested_actor_id!==input.actorId||old.requested_device_id!==input.deviceId||old.authority_id!==input.authorityId||old.authority_epoch!==input.authorityEpoch)throw new HostError('IDEMPOTENCY_CONFLICT');return receipt(Number(old.expires_at));}
      if(tenant.authority_id!==input.authorityId||tenant.authority_epoch!==input.authorityEpoch)throw new HostError('AUTH_REVOKED');
      if(input.issuedAt>unit.time+1000||input.expiresAt<=unit.time)throw new HostError('AUTH_REVOKED');
      if(unit.list('code_collision').length)throw new HostError('IDEMPOTENCY_CONFLICT');
      unit.insert('pairings',{id,revision:'1',operation_id:input.operationId,payload_digest:payloadDigest,enrollment_format:'anyvia.host.enrollment/2',enrollment_binding_version:2,device_code_digest:digest(input.deviceCode),user_code_digest:digest(input.userCode),state:'pending',key_thumbprint:keyThumbprint,os:input.os,arch:input.arch,issued_at:input.issuedAt,expires_at:input.expiresAt,interval:5000,last_poll:0,owner_id:null,node_id:null,requested_actor_id:input.actorId,requested_device_id:input.deviceId,authority_id:input.authorityId,authority_epoch:input.authorityEpoch});
      if(predecessor)unit.update('pairings',predecessor,{renewal_operation_id:input.operationId,renewal_payload_digest:payloadDigest});
      return receipt(input.expiresAt);
    });
  }
  approvePairing(scope: TxScope, userCode: string, thumbprint: string, capacity: ResourceVector, strongAuthAt: number): Promise<{ node_id: string }> {
    resources(capacity); return this.run(scope, [{ name: "pairing", table: "pairings", where: { user_code_digest: digest(userCode) } }], unit => {
      member(unit, true); if (strongAuthAt > unit.time || strongAuthAt + 300000 <= unit.time) throw new HostError("AUTH_REVOKED"); const pairing = unit.one("pairing");
      if (pairing.state !== "pending" || pairing.expires_at as number <= unit.time || pairing.key_thumbprint !== thumbprint) throw new HostError("AUTH_REVOKED");
      if(pairing.enrollment_format!==undefined&&pairing.enrollment_format!=='anyvia.host.enrollment/1'&&pairing.enrollment_format!=='anyvia.host.enrollment/2'||pairing.enrollment_format==='anyvia.host.enrollment/2'&&(pairing.enrollment_binding_version!==2||pairing.requested_actor_id!==scope.actor||pairing.requested_device_id!==scope.device||pairing.authority_id!==unit.one('tenant').authority_id||pairing.authority_epoch!==unit.one('tenant').authority_epoch))throw new HostError('AUTH_REVOKED');
      const node = randomUUID(); unit.insert("nodes", { id: node, revision: "1", owner_id: scope.actor, generation: "1", connection_epoch: "0", enrollment_key: thumbprint,enrollment_format:pairing.enrollment_format??'anyvia.host.enrollment/1',enrollment_binding_version:pairing.enrollment_format==='anyvia.host.enrollment/2'?2:1, os: pairing.os, arch: pairing.arch, approved_capacity: capacity, used: emptyResources(), resource_fence: "0", trust_profile: "owned-runtime", approved_manifest_digest: null, revoked_at: null, draining: false, last_seen_at: 0, certificate_thumbprint: null, boot_id: null });
      unit.update("pairings", pairing, { state: "approved", owner_id: scope.actor, node_id: node, bootstrap_expires_at: unit.time + 300000, authority_id:unit.one('tenant').authority_id,authority_epoch:unit.one('tenant').authority_epoch }); return { node_id: node };
    });
  }
  pollPairing(scope: TxScope, deviceCode: string, provedThumbprint: string): Promise<StoredEntity> {
    return this.run(scope, [{ name: "pairing", table: "pairings", where: { device_code_digest: digest(deviceCode) } }], unit => {
      const pairing = unit.one("pairing"); if (pairing.key_thumbprint !== provedThumbprint || pairing.expires_at as number <= unit.time || pairing.state === "consumed") throw new HostError("AUTH_REVOKED");
      if (Number(pairing.last_poll) + Number(pairing.interval) > unit.time) return unit.update("pairings", pairing, { interval: Number(pairing.interval) + 5000, error: "slow_down" });
      if (pairing.state !== "approved") return unit.update("pairings", pairing, { last_poll: unit.time, error: "authorization_pending" });
      if (pairing.bootstrap_expires_at as number <= unit.time) throw new HostError("AUTH_REVOKED"); return unit.update("pairings", pairing, { state: "consumed", last_poll: unit.time });
    });
  }
  connect(scope: TxScope, identity: { node: string; generation: string; certificateThumbprint: string }, hello: HostHandshake, hub: string): Promise<{ connection_epoch: string; server_time: number; stream_id: string; stream_generation: string; telemetry?: boolean }> {
    return this.run(scope, [{ name: "node", table: "nodes", where: { id: identity.node } }, { name: "streams", table: "streams", where: { principal_id: identity.node, direction: "down" } }], unit => {
      const node = unit.one("node"); const tenant = unit.one("tenant");
      if(hostEnrollmentNeedsReauthorization(node))throw new HostError('AUTH_REVOKED');
      if (hello.protocol !== "anyvia.host/1" || hello.tenant_id !== scope.tenant || hello.node_id !== node.id || hello.node_generation !== node.generation || identity.generation !== node.generation || node.revoked_at !== null || node.certificate_thumbprint !== identity.certificateThumbprint || tenant.quarantined || (node.approved_manifest_digest !== undefined && node.approved_manifest_digest !== null && node.approved_manifest_digest !== hello.manifest_digest)) throw new HostError("AUTH_REVOKED");
      identifier(hello.boot_id); decimal(hello.cursor); const epoch = increment(String(node.connection_epoch));
      unit.update("nodes", node, { connection_epoch: epoch, boot_id: hello.boot_id,connected_manifest_digest:hello.manifest_digest, hub_id: hub, transport: "outbound", last_seen_at: unit.time, lease_until: unit.time + HOST_LIMITS.staleMs });
      const old = unit.list("streams")[0]; const stream = old ?? unit.insert("streams", { id: randomUUID(), revision: "1", principal_id: node.id, direction: "down", generation: "1", position: "0", authorization_generation: "1", authority_id: tenant.authority_id });
      if (hello.stream_id !== null && (hello.stream_id !== stream.id || hello.stream_generation !== stream.generation)) throw new HostError("CURSOR_EXPIRED");
      return { connection_epoch: epoch, server_time: unit.time, stream_id: stream.id, stream_generation: String(stream.generation), ...(hello.telemetry === true ? { telemetry: true } : {}) };
    });
  }
  heartbeat(scope: TxScope, nodeId: string, epoch: string, stats?: HostStats): Promise<void> { if (stats) decodeHostStats(stats); return this.run(scope, [{ name: "node", table: "nodes", where: { id: nodeId } }], unit => { const node = unit.one("node"); if (node.revoked_at !== null || node.connection_epoch !== epoch) throw new HostError("FENCE_STALE"); unit.update("nodes", node, { last_seen_at: unit.time, lease_until: unit.time + HOST_LIMITS.staleMs, ...(stats ? { reported_stats: stats, stats_received_at: unit.time } : {}) }); }); }
  async heartbeatMany(scope: TxScope, observations: Array<{ node: string; epoch: string; stats?: HostStats }>): Promise<string[]> { return (await this.heartbeatBatch(scope, observations)).accepted; }
  heartbeatBatch(scope: TxScope, observations: Array<{ node: string; epoch: string; stats?: HostStats }>): Promise<{ accepted: string[]; retired: HeartbeatRetirement[] }> {
    if (!scope.service || scope.device || scope.session || observations.length > 512 || new Set(observations.map(value => value.node)).size !== observations.length) throw new HostError("AUTH_REVOKED"); observations.forEach(value => { identifier(value.node); decimal(value.epoch); if (value.stats) decodeHostStats(value.stats); });
    return this.database.transact(scope, { reads: [{ name: "nodes", table: "nodes", ids: observations.map(value => value.node) }], apply: (rows, time) => {
      const accepted: string[] = [], retired: HeartbeatRetirement[] = [], unit = new ExecutionUnit(rows, scope, time);
      for (const observation of observations) {
        const node = unit.list("nodes").find(row => row.id === observation.node);
        if (!node) continue;
        // A previously authenticated connection can be superseded while its
        // heartbeat waits in the Hub queue. Return the authoritative witness
        // only after this original transaction commits. It grants no lease and
        // cannot excuse a missing node, a future epoch or an unproved error.
        if (BigInt(String(node.connection_epoch)) > BigInt(observation.epoch)) {
          retired.push({ node: node.id, epoch: observation.epoch, current_epoch: String(node.connection_epoch), reason: node.revoked_at === null ? "replaced" : "revoked", revoked_at: node.revoked_at as number | null, decided_at: time }); continue;
        }
        if (node.revoked_at !== null || node.connection_epoch !== observation.epoch) continue;
        accepted.push(node.id); unit.update("nodes", node, { last_seen_at: time, lease_until: time + HOST_LIMITS.staleMs, ...(observation.stats ? { reported_stats: observation.stats, stats_received_at: time } : {}) });
      }
      return { result: { accepted, retired }, writes: unit.writes };
    } });
  }
  revoke(scope: TxScope, nodeId: string, expectedRevision?:string): Promise<void> { return this.run(scope, [{ name: "node", table: "nodes", where: { id: nodeId } }], unit => { const actor = member(unit, true); const node = unit.one("node"); if (node.owner_id !== actor.id && actor.role !== "owner") throw new HostError("AUTH_REVOKED"); if(expectedRevision!==undefined&&node.revision!==decimal(expectedRevision))throw new HostError('FENCE_STALE');unit.update("nodes", node, { revoked_at: unit.time, generation: increment(String(node.generation)), connection_epoch: increment(String(node.connection_epoch)), draining: true }); }); }
  manage(scope: TxScope, nodeId: string, operation: "drain" | "resume", expectedRevision?:string): Promise<void> {if(operation!=='drain'&&operation!=='resume')throw new HostError('INVALID_REQUEST');return this.run(scope, [{ name: "node", table: "nodes", where: { id: nodeId } }], unit => { const actor = member(unit, true); const node = unit.one("node"); if (node.owner_id !== actor.id || node.revoked_at !== null||operation==='resume'&&hostEnrollmentNeedsReauthorization(node)) throw new HostError("AUTH_REVOKED");if(expectedRevision!==undefined&&node.revision!==decimal(expectedRevision))throw new HostError('FENCE_STALE'); unit.update("nodes", node, { draining: operation === "drain" }); }); }
  beginCapabilityProbe(scope: TxScope, nodeId: string): Promise<{ nonce: string; expires_at: number }> {
    return this.run(scope, [{ name: "node", table: "nodes", where: { id: nodeId } }], unit => { member(unit, true); const node = unit.one("node"); if (node.owner_id !== scope.actor || node.revoked_at !== null) throw new HostError("AUTH_REVOKED"); const challenge = { nonce: randomUUID(), expires_at: unit.time + 300000 }; unit.update("nodes", node, { capability_challenge: challenge, capability_probe: null }); return challenge; });
  }
  capabilityChallenge(scope: TxScope, identity: { node: string; generation: string; certificateThumbprint: string }): Promise<{ nonce: string; expires_at: number }> {
    return this.run(scope, [{ name: "node", table: "nodes", where: { id: identity.node } }], unit => { const node = unit.one("node"), challenge = node.capability_challenge as { nonce: string; expires_at: number } | undefined; if (!scope.service || scope.actor !== node.id || node.revoked_at !== null || node.generation !== identity.generation || node.certificate_thumbprint !== identity.certificateThumbprint || !challenge || challenge.expires_at <= unit.time) throw new HostError("CAPABILITY_UNVERIFIED"); return challenge; });
  }
  recordCapabilityProbe(scope: TxScope, identity: { node: string; generation: string; certificateThumbprint: string }, input: { nonce: string; digest: string; instances: StoredEntity[]; checkouts: StoredEntity[] }): Promise<void> {
    canonicalHost(input); if (Object.keys(input).sort().join(",") !== "checkouts,digest,instances,nonce" || !Array.isArray(input.instances) || !Array.isArray(input.checkouts) || input.instances.length > 16 || input.checkouts.length > 16 || !input.instances.length || !/^sha256:[0-9a-f]{64}$/.test(input.digest) || input.digest !== "sha256:" + digest(canonicalHost({ instances: input.instances, checkouts: input.checkouts }))) throw new HostError("INVALID_REQUEST");
    return this.run(scope, [{ name: "node", table: "nodes", where: { id: identity.node } }], unit => {
      const node = unit.one("node"), challenge = node.capability_challenge as { nonce: string; expires_at: number } | undefined;
      if (!scope.service || scope.actor !== node.id || node.revoked_at !== null || node.generation !== identity.generation || node.certificate_thumbprint !== identity.certificateThumbprint || !challenge || challenge.nonce !== input.nonce || challenge.expires_at <= unit.time) throw new HostError("CAPABILITY_UNVERIFIED");
      for (const instance of input.instances) { identifier(instance.id); identifier(instance.connector_revision); if (Object.keys(instance).some(key => !["id", "revision", "node_id", "account_owner", "connector_revision", "checkout_id", "provider", "manifest_approved", "capability_verified", "executable_digest", "operations", "context_trace_complete", "cost_enforceable", "runtime_profile", "resource_enforcement"].includes(key)) || instance.runtime_profile !== "owned-runtime" || instance.context_trace_complete !== false || instance.cost_enforceable !== false || instance.node_id !== node.id || instance.account_owner !== node.owner_id || !["codex", "opencode", "acp"].includes(String(instance.provider)) || instance.capability_verified !== true || instance.manifest_approved !== false || !/^sha256:[0-9a-f]{64}$/.test(String(instance.executable_digest)) || !Array.isArray(instance.operations) || !(instance.operations as string[]).every(operation => ["create", "resume", "append", "steer", "approval", "cancel"].includes(operation))) throw new HostError("CAPABILITY_UNVERIFIED");
        if (instance.resource_enforcement !== undefined) { const enforcement = closedObject(instance.resource_enforcement, ["format", "profile", "limits", "launcher_digest", "network"]); resources(enforcement.limits as ResourceVector); if (enforcement.format !== "anyvia.runtime.resource-enforcement/1" || enforcement.profile !== "linux-uid-cgroup-landlock" || node.os !== "linux" || instance.provider === "opencode" || !/^sha256:[0-9a-f]{64}$/.test(String(enforcement.launcher_digest)) || !["none", "namespace-unix-broker"].includes(String(enforcement.network)) || (enforcement.limits as ResourceVector).gpu_slots !== "0" || (enforcement.limits as ResourceVector).bandwidth_bytes !== "0") throw new HostError("CAPABILITY_UNVERIFIED"); }
      }
      for (const checkout of input.checkouts) { identifier(checkout.id); identifier(checkout.space_id); if (Object.keys(checkout).some(key => !["id", "revision", "node_id", "space_id", "generation", "active_attempt", "mode", "root_id", "repository_id", "relative_path", "base_commit", "local_fingerprint", "provisioned", "locality_score"].includes(key)) || checkout.node_id !== node.id || !["isolated", "shared"].includes(String(checkout.mode)) || checkout.active_attempt !== null || checkout.generation !== "1" || typeof checkout.provisioned !== "boolean") throw new HostError("CAPABILITY_UNVERIFIED"); }
      unit.update("nodes", node, { capability_probe: { ...input, recorded_at: unit.time, expires_at: challenge.expires_at }, capability_challenge: null });
    });
  }
  approveManifest(scope: TxScope, nodeId: string, input: { digest: string; instance: StoredEntity; checkout: StoredEntity }): Promise<void> {
    return this.run(scope, [{ name: "node", table: "nodes", where: { id: nodeId } }, { name: "instance", table: "instances", where: { id: input.instance.id } }, { name: "checkout", table: "checkouts", where: { id: input.checkout.id } }], unit => {
      const actor = member(unit, true); const node = unit.one("node"); if (node.owner_id !== actor.id || input.instance.node_id !== nodeId || input.checkout.node_id !== nodeId || input.instance.account_owner !== actor.id || input.instance.capability_verified !== true || input.instance.manifest_digest !== input.digest) throw new HostError("AUTH_REVOKED");
      const probe = node.capability_probe as { digest: string; expires_at: number; instances: StoredEntity[]; checkouts: StoredEntity[] } | undefined;
      const instance = { ...input.instance }; delete instance.manifest_digest;
      if (!probe || probe.digest !== input.digest || probe.expires_at <= unit.time || !probe.instances.some(row => canonicalHost(row) === canonicalHost(instance)) || !probe.checkouts.some(row => canonicalHost(row) === canonicalHost(input.checkout)) || input.instance.checkout_id !== input.checkout.id) throw new HostError("CAPABILITY_UNVERIFIED");
      canonicalHost(input); const oldInstance = unit.list("instance")[0], oldCheckout = unit.list("checkout")[0];
      if (oldInstance && canonicalHost(oldInstance) !== canonicalHost({ ...input.instance, manifest_approved: true }) || oldCheckout && canonicalHost(oldCheckout) !== canonicalHost(input.checkout)) throw new HostError("IDEMPOTENCY_CONFLICT");
      if (!oldInstance) unit.insert("instances", { ...input.instance, manifest_approved: true }); if (!oldCheckout) unit.insert("checkouts", input.checkout); unit.update("nodes", node, { approved_manifest_digest: input.digest });
    });
  }
}
