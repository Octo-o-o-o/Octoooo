import { test, expect } from "vitest";
import { createServer } from "node:https";
import { generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { canonicalHost } from "@anyvia/contracts/host";
import { RemoteRecoveryAnchor } from "../apps/gateway/src/adapters/host-transport/remote-recovery.js";
import { verifyCleanupCapability } from "../apps/gateway/src/adapters/hosted-execution/cleanup-proof.js";
import { publicTlsFixture } from "./w13-public-tls-fixture.js";
import { fetchHandoffExclusion } from "../apps/gateway/src/adapters/handoff-exclusion.js";
import type { HandoffAuthorization } from "../apps/gateway/src/modules/execution/ports/migration.js";
import { hostDigest } from "../protocol/src/host-ticket.js";

test("A24/A25 independent TLS authority pins fresh signed pages and exact cleanup incarnation; invalid evidence stays quarantined", async () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-anchor-tls-")), keys = generateKeyPairSync("ed25519"), { cert, key } = publicTlsFixture("localhost"); let fault = "", reads = 0;
  const records = [{ id: "member-revoked", sequence: "1", value: { kind: "membership_revoked", member: "old-owner" } }, { id: "source-deleted", sequence: "2", value: { kind: "content_deleted", source: "private-source" } }];
  const server = createServer({ cert, key, ca: cert, requestCert: true, rejectUnauthorized: true, minVersion: "TLSv1.3" }, (req, res) => {
    let raw = ""; req.on("data", bytes => raw += bytes); req.on("end", () => {
      const request = JSON.parse(raw), now = Date.now(); let envelope: unknown;
      if (req.url === "/verify-handoff") {
        const handoff = request.handoff, proof = { format: "anyvia.handoff.exclusion/1", nonce: fault === "nonce" ? "stale" : request.nonce, handoff_id: handoff.id, tenant: handoff.tenant, source_authority: handoff.source_authority, target_authority: handoff.target_authority, archive_digest: fault === "archive" ? hostDigest("other-archive") : handoff.archive_digest, generation: "1", old_db_writers_excluded: true, old_issuers_disabled: true, old_tickets_excluded: fault !== "old-tickets", old_io_writers_excluded: fault !== "old-io", target_activation_exclusive: fault !== "exclusive", basis_digest: hostDigest("synthetic-read-only-exclusion-observation"), issued_at: now, expires_at: fault === "expired" ? now - 1 : now + 30000 };
        envelope = { proof, signature: fault === "signature" ? "invalid" : sign(null, Buffer.from(canonicalHost(proof)), keys.privateKey).toString("base64url") };
      } else if (req.url === "/verify-cleanup") {
        const proof = { format: "anyvia.cleanup.capability/1", nonce: request.nonce, tenant: request.tenant, allocation: request.allocation, incarnation: fault === "incarnation" ? "reused-id" : request.incarnation, service: request.service, operations: request.operations, capability_digest: hostDigest("actual-synthetic-IAM-permission"), issued_at: now, expires_at: now + 30000, ...(request.handoff ? { exclusive_assignment: { handoff_id: fault === "assignment" ? "other-handoff" : request.handoff.id, source_authority: request.handoff.source_authority, target_authority: request.handoff.target_authority, generation: "1", prior_credential_revoked: fault !== "credential", target_has_permission: fault !== "permission" } } : {}) }; envelope = { proof, signature: sign(null, Buffer.from(canonicalHost(proof)), keys.privateKey).toString("base64url") };
      } else {
        reads++; const after = request.input.after ?? "0", selected = request.operation === "append" ? [{ id: request.input.id, sequence: "3", value: request.input.value }] : records.filter(record => record.sequence === (BigInt(after) + 1n).toString());
        if (fault === "gap" && after === "0") selected[0] = { ...records[1]! };
        const page = { format: "anyvia.recovery.response/1", tenant: request.tenant, nonce: fault === "nonce" ? "old-response" : request.nonce, issued_at: now, expires_at: fault === "expired" ? now - 1 : now + 30000, sequence: fault === "head" && after !== "0" ? "3" : request.operation === "append" ? "3" : "2", digest: hostDigest(fault==='digest'&&after!=='0'?'synthetic-other-authority-head':"synthetic-current-authority-head"), complete: fault !== "incomplete", records: selected, next: request.operation === "append" || after === "1" ? null : "1" }; envelope = { page, signature: fault === "signature" ? "invalid" : sign(null, Buffer.from(canonicalHost(page)), keys.privateKey).toString("base64url") };
      }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(envelope));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const endpoint = "https://localhost:" + (server.address() as { port: number }).port + "/";
  const paths = { ca: join(root, "ca.crt"), cert: join(root, "client.crt"), key: join(root, "client.key"), authority_key: join(root, "authority.pub") }; writeFileSync(paths.ca, cert); writeFileSync(paths.cert, cert); writeFileSync(paths.key, key, { mode: 0o600 }); writeFileSync(paths.authority_key, keys.publicKey.export({ format: "pem", type: "spki" }));
  const anchor = new RemoteRecoveryAnchor({ kind: "https_authority", endpoint, ...paths });
  try {
    expect(await anchor.read("tenant-a")).toEqual({ complete: true, sequence: "2", digest:hostDigest('synthetic-current-authority-head'),records: records.map(({ id, value }) => ({ id, value })) }); expect(reads).toBe(2);
    expect((await anchor.append("tenant-a", "new-delete", { kind: "content_deleted", source: "new-source" })).sequence).toBe("3");
    for (const injection of ["nonce", "expired", "signature", "gap"]) { fault = injection; await expect(anchor.read("tenant-a")).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" }); }
    for (const injection of ["head", "digest", "incomplete"]) { fault = injection; expect((await anchor.read("tenant-a")).complete).toBe(false); }
    fault = ""; const cleanup = { ...paths, proof_key: paths.authority_key, service: "cleanup-a", endpoint }; expect(await verifyCleanupCapability(cleanup, "tenant-a", "allocation-a", "incarnation-a")).toBe(hostDigest("actual-synthetic-IAM-permission")); fault = "incarnation"; await expect(verifyCleanupCapability(cleanup, "tenant-a", "allocation-a", "incarnation-a")).rejects.toMatchObject({ code: "CAPABILITY_UNVERIFIED" });
    const handoff: HandoffAuthorization = { format: "anyvia.exclusive-handoff/1", id: "handoff-a", tenant: "tenant-a", source_authority: "source-a", target_authority: "target-b", archive_id: "archive-a", archive_digest: hostDigest("archive-a"), fresh_owner: "new-owner", issued_at: Date.now(), expires_at: Date.now() + 30000, old_issuer_disabled: true, cleanup: [] };
    fault = ""; expect((await fetchHandoffExclusion({ endpoint, ...paths }, handoff, paths.authority_key)).proof.target_activation_exclusive).toBe(true);
    for (const injection of ["nonce", "expired", "signature", "archive", "old-tickets", "old-io", "exclusive"]) { fault = injection; await expect(fetchHandoffExclusion({ endpoint, ...paths }, handoff, paths.authority_key)).rejects.toMatchObject({ code: "RESTORE_QUARANTINED" }); }
    fault = ""; expect(await verifyCleanupCapability(cleanup, "tenant-a", "allocation-a", "incarnation-a", handoff)).toBe(hostDigest("actual-synthetic-IAM-permission"));
    for (const injection of ["assignment", "credential", "permission", "incarnation"]) { fault = injection; await expect(verifyCleanupCapability(cleanup, "tenant-a", "allocation-a", "incarnation-a", handoff)).rejects.toMatchObject({ code: "CAPABILITY_UNVERIFIED" }); }
  } finally { anchor.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(root, { recursive: true }); }
}, 30000);
