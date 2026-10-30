import { createHash, createPublicKey, verify, X509Certificate, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { HostError, canonicalHost, identifier,closedObject } from "@anyvia/contracts/host";
import {verifyHostEnrollmentStart,type HostEnrollmentStatus} from '@anyvia/contracts/host-enrollment';
import type { ExecutionDatabase, TxScope } from "../../modules/execution/ports/database.js";
import type { HostDirectory } from "../../modules/execution/application/host-directory.js";
import {HostCertificateRecovery} from './certificate-recovery.js';
import type {CertificateIssuer} from './certificate-issuer.js';
export type {CertificateIssuer} from './certificate-issuer.js';

const exec = promisify(execFile);
export interface EnrollmentProof { public_key: string; signature: string; input: { tenant: string; os: string; arch: string; device_code: string | null; csr: string | null } }
function keyProof(proof: EnrollmentProof): string {
  closedObject(proof,['public_key','signature','input']);closedObject(proof.input,['tenant','os','arch','device_code','csr']);
  if (Buffer.byteLength(canonicalHost(proof)) > 32768) throw new HostError("INVALID_REQUEST"); identifier(proof.input.tenant); identifier(proof.input.os); identifier(proof.input.arch);
  const key = createPublicKey(proof.public_key); if (key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(canonicalHost(proof.input)), key, Buffer.from(proof.signature, "base64url"))) throw new HostError("AUTH_REVOKED");
  return `sha256:${createHash("sha256").update(key.export({ format: "der", type: "spki" })).digest("hex")}`;
}
/** Offline-owned CA, isolated temporary files, fixed clientAuth extensions, no CSR-supplied privileges. */
export class OpenSslCertificateIssuer implements CertificateIssuer {
  constructor(private readonly ca: string, private readonly key: string, private readonly openssl: string) { if (![ca, key, openssl].every(isAbsolute)) throw new HostError("INVALID_REQUEST"); }
  async issue(tenant: string, node: string, csr: string, publicKey: string) {
    identifier(tenant); identifier(node); const directory = await mkdtemp(join(tmpdir(), "anyvia-enrollment-"));
    try { const request = join(directory, "request.pem"), extensions = join(directory, "client.ext"), output = join(directory, "client.pem"); await writeFile(request, csr, { mode: 0o600 });
      const checked = await exec(this.openssl, ["req", "-in", request, "-verify", "-noout", "-pubkey"], { timeout: 10000, maxBuffer: 32768 });
      const key = createPublicKey(checked.stdout); if (!key.export({ format: "der", type: "spki" }).equals(createPublicKey(publicKey).export({ format: "der", type: "spki" }))) throw new HostError("AUTH_REVOKED");
      await writeFile(extensions, `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\nsubjectAltName=URI:urn:anyvia:${tenant}:${node}\n`, { mode: 0o600 });
      await exec(this.openssl, ["x509", "-req", "-in", request, "-CA", this.ca, "-CAkey", this.key, "-set_serial", `0x${randomUUID().replaceAll("-", "")}`, "-days", "1", "-extfile", extensions, "-out", output], { timeout: 10000, maxBuffer: 32768 });
      const certificate = await readFile(output, "utf8"); return { certificate, expires_at: Date.parse(new X509Certificate(certificate).validTo) };
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
}
export class EnrollmentService {
  constructor(private readonly db: ExecutionDatabase, private readonly directory: HostDirectory, private readonly issuer: CertificateIssuer, private readonly now: () => number = Date.now,private readonly installation?:{installationId:string;tenant:string;assertFresh():Promise<void>}) {}
  private scope(tenant: string): TxScope { return { tenant, actor: "host-enrollment", service: true, device: null, requestId: randomUUID(), observedAt: this.now() }; }
  private async fresh(tenant:string){if(this.installation){if(tenant!==this.installation.tenant)throw new HostError('TENANT_MISMATCH');await this.installation.assertFresh();}}
  recoverCertificate(input:unknown,ownerDatabase:ExecutionDatabase,ownerScope:TxScope){if(!this.installation)throw new HostError('CAPABILITY_UNVERIFIED');return new HostCertificateRecovery(ownerDatabase,this.issuer,this.installation,this.now,ownerScope).recover(input);}
  certificateRecoveryStatus(input:unknown){if(!this.installation)throw new HostError('CAPABILITY_UNVERIFIED');return new HostCertificateRecovery(this.db,this.issuer,this.installation,this.now).status(input);}
  async start(proof: EnrollmentProof) { proof=structuredClone(proof);const thumbprint = keyProof(proof); if (proof.input.device_code !== null || proof.input.csr !== null) throw new HostError("INVALID_REQUEST");await this.fresh(proof.input.tenant);return this.directory.startPairing(this.scope(proof.input.tenant), thumbprint, proof.input.os, proof.input.arch).then(value => ({ ...value, key_thumbprint: thumbprint })); }
  async startDurable(input:unknown){
    const {value,keyThumbprint,payloadDigest}=verifyHostEnrollmentStart(input);
    if(!this.installation||value.input.installationId!==this.installation.installationId||!this.issuer.issuePublic)throw new HostError('CAPABILITY_UNVERIFIED');
    await this.fresh(value.input.tenant);return this.directory.startPairingDurable(this.scope(value.input.tenant),value.input,keyThumbprint,payloadDigest);
  }
  async statusDurable(input:unknown):Promise<HostEnrollmentStatus>{
    const {value,keyThumbprint,payloadDigest}=verifyHostEnrollmentStart(input);
    if(!this.installation||value.input.installationId!==this.installation.installationId)throw new HostError('CAPABILITY_UNVERIFIED');
    await this.fresh(value.input.tenant);
    const id='pairing-v2:'+createHash('sha256').update(canonicalHost([value.input.tenant,value.input.operationId])).digest('hex');
    return this.db.transact(this.scope(value.input.tenant),{readOnly:true,reads:[{name:'pairing',table:'pairings',where:{id}},{name:'tenant',table:'tenants',where:{id:value.input.tenant}}],apply:(rows,time)=>{
      const p=rows.get('pairing')?.[0],tenant=rows.get('tenant')?.[0];
      if(!p)throw new HostError('DELIVERY_UNKNOWN');
      if(p.payload_digest!==payloadDigest||p.key_thumbprint!==keyThumbprint||p.enrollment_binding_version!==2||p.requested_actor_id!==value.input.actorId||p.requested_device_id!==value.input.deviceId||p.expires_at!==value.input.expiresAt)throw new HostError('IDEMPOTENCY_CONFLICT');
      if(!tenant||tenant.status!=='active'||tenant.quarantined!==false||p.authority_id!==tenant.authority_id||p.authority_epoch!==tenant.authority_epoch)throw new HostError('AUTH_REVOKED');
      if(!['pending','approved','consumed'].includes(String(p.state)))throw new HostError('DELIVERY_UNKNOWN');
      const expired=p.state==='pending'&&Number(p.expires_at)<=time&&p.node_id===null&&p.owner_id===null&&!p.certificate;
      const result:HostEnrollmentStatus={format:'anyvia.host.enrollment-status/2',operationId:value.input.operationId,payloadDigest,keyThumbprint,expiresAt:value.input.expiresAt,observedAt:time,state:typeof p.renewal_operation_id==='string'?'superseded':expired?'expired_unapproved':p.state as 'pending'|'approved'|'consumed',nodeId:p.node_id===null?null:identifier(p.node_id),nextOperationId:typeof p.renewal_operation_id==='string'?p.renewal_operation_id:null};
      return{result,writes:[]};
    }});
  }
  async renewDurable(input:unknown){
    const row=closedObject(input,['previous','next']),previous=verifyHostEnrollmentStart(row.previous),next=verifyHostEnrollmentStart(row.next);
    if(!this.installation||previous.value.input.installationId!==this.installation.installationId||next.value.input.installationId!==this.installation.installationId||previous.value.input.tenant!==next.value.input.tenant||previous.keyThumbprint!==next.keyThumbprint||!this.issuer.issuePublic)throw new HostError('TARGET_CHANGED');
    await this.fresh(next.value.input.tenant);
    return this.directory.startPairingDurable(this.scope(next.value.input.tenant),next.value.input,next.keyThumbprint,next.payloadDigest,{operationId:previous.value.input.operationId,payloadDigest:previous.payloadDigest});
  }
  async poll(proof: EnrollmentProof): Promise<Record<string, unknown>> {
    proof=structuredClone(proof);const thumbprint = keyProof(proof), { tenant, device_code: code, csr } = proof.input;if (!code) throw new HostError("INVALID_REQUEST");await this.fresh(tenant);const codeDigest = createHash("sha256").update(code).digest("hex");
    const old = await this.db.transact(this.scope(tenant), { readOnly: true, reads: [{ name: "pairing", table: "pairings", where: { device_code_digest: codeDigest } }], apply: rows => { const p = rows.get("pairing")![0]; if (p?.key_thumbprint !== thumbprint) throw new HostError("AUTH_REVOKED"); return { result: p, writes: [] }; } });
    if(old.enrollment_format!==undefined&&old.enrollment_format!=='anyvia.host.enrollment/1'&&old.enrollment_format!=='anyvia.host.enrollment/2')throw new HostError('PROTOCOL_INCOMPATIBLE');
    if(old.enrollment_format==='anyvia.host.enrollment/2'&&old.enrollment_binding_version!==2)throw new HostError('AUTH_REVOKED');
    const direct=old.enrollment_format==='anyvia.host.enrollment/2'&&csr===null,csrDigest=createHash('sha256').update(direct?'direct:'+proof.public_key:csr??'').digest('hex');
    if(!direct&&!csr||direct&&!this.issuer.issuePublic)throw new HostError('INVALID_REQUEST');
    if (old.certificate) { if (old.csr_digest !== csrDigest) throw new HostError("IDEMPOTENCY_CONFLICT"); return { node_id: old.node_id, certificate: old.certificate, expires_at: old.certificate_expires_at }; }
    if (Number(old.bootstrap_expires_at ?? old.expires_at) <= this.now()) throw new HostError("AUTH_REVOKED");
    const pairing = old.state === "consumed" ? old : await this.directory.pollPairing(this.scope(tenant), code, thumbprint); if (pairing.state !== "consumed") return { error: pairing.error, interval: Number(pairing.interval) / 1000 };
    const certificate = direct?await this.issuer.issuePublic!(tenant,String(pairing.node_id),proof.public_key):await this.issuer.issue(tenant, String(pairing.node_id), csr!, proof.public_key);await this.fresh(tenant);
    return this.db.transact(this.scope(tenant), { reads: [{ name: "pairing", table: "pairings", where: { id: pairing.id } }, { name: "node", table: "nodes", where: { id: String(pairing.node_id) } },{name:'tenant',table:'tenants',where:{id:tenant}}], apply: (rows, time) => {
      const p = rows.get("pairing")![0], node = rows.get("node")![0]; if (!p||!node||node.id!==p.node_id||p.node_id!==pairing.node_id||p.key_thumbprint!==thumbprint||node.revoked_at !== null || p.state !== "consumed" || p.bootstrap_expires_at as number <= time) throw new HostError("AUTH_REVOKED");
      const current=rows.get('tenant')![0];if(!current||current.status!=='active'||current.quarantined!==false||p.authority_id!==undefined&&(p.authority_id!==current.authority_id||p.authority_epoch!==current.authority_epoch))throw new HostError('AUTH_REVOKED');
      // Another poll may have committed while this signer awaited issuance.
      // The original operation keeps its first certificate; the unused local
      // candidate cannot rotate its node or replace that durable receipt.
      if(p.certificate){if(p.csr_digest!==csrDigest)throw new HostError('IDEMPOTENCY_CONFLICT');return{result:{node_id:p.node_id,certificate:p.certificate,expires_at:p.certificate_expires_at},writes:[]};}
      const fingerprint = new X509Certificate(certificate.certificate).fingerprint256;
      return { result: { node_id: node.id, certificate: certificate.certificate, expires_at: certificate.expires_at }, writes: [{ table: "nodes", expectedRevision: node.revision, value: { ...node, revision: (BigInt(node.revision) + 1n).toString(), enrollment_public_key:proof.public_key,enrollment_format:p.enrollment_format??'anyvia.host.enrollment/1',certificate_thumbprint: fingerprint, certificate_expires_at: certificate.expires_at } }, { table: "pairings", expectedRevision: p.revision, value: { ...p, revision: (BigInt(p.revision) + 1n).toString(), certificate: certificate.certificate, certificate_expires_at: certificate.expires_at, csr_digest: csrDigest } }] };
    } });
  }
  async rotate(scope: TxScope, nodeId: string, proof: EnrollmentProof) {
    const thumbprint = keyProof(proof); if (proof.input.tenant !== scope.tenant || !proof.input.csr || proof.input.device_code !== null) throw new HostError("AUTH_REVOKED");
    const node = await this.db.transact(scope, { readOnly: true, reads: [{ name: "node", table: "nodes", where: { id: nodeId } }], apply: rows => { const node = rows.get("node")![0]; if (!scope.service || scope.actor !== nodeId || node?.revoked_at !== null || node.enrollment_key !== thumbprint) throw new HostError("AUTH_REVOKED"); return { result: node, writes: [] }; } });
    const next = await this.issuer.issue(scope.tenant, node.id, proof.input.csr, proof.public_key);
    await this.db.transact(scope, { reads: [{ name: "node", table: "nodes", where: { id: nodeId } }], apply: rows => { const current = rows.get("node")![0]!; if (current.revision !== node.revision || current.revoked_at !== null) throw new HostError("FENCE_STALE"); return { result: undefined, writes: [{ table: "nodes", expectedRevision: node.revision, value: { ...current, revision: (BigInt(current.revision) + 1n).toString(), previous_certificate_thumbprints: [...(current.previous_certificate_thumbprints as string[] ?? []), current.certificate_thumbprint].slice(-8), certificate_thumbprint: new X509Certificate(next.certificate).fingerprint256, certificate_expires_at: next.expires_at, connection_epoch: (BigInt(String(current.connection_epoch)) + 1n).toString() } }] }; } }); return next;
  }
}
