import { protectLocal, unprotectLocal, localProtectionAvailable } from '../windows-private-fs.js';
import { SecretMountProtection } from './mcp-secret-mount.js';
import { MacMcpProtection } from './mcp-mac-protection.js';
export interface CredentialProtection {
  readonly id: string;
  status(): string;
  protect(clear: Buffer, entropy: Buffer): Buffer;
  unprotect(ciphertext: Buffer, entropy: Buffer): Buffer;
  cleanup(entropy: Buffer): 'removed'|'external_reference_retained'|'not_applicable';
  close(): void;
}
export function credentialProtection(ledgerPath: string, env: NodeJS.ProcessEnv = process.env): CredentialProtection {
  const reference = env.ANYVIA_MCP_SECRET_MOUNT;
  if (reference !== undefined) {
    if (process.platform !== 'linux' || !reference) throw new Error('Explicit secret mount is supported only on Linux');
    return new SecretMountProtection(reference, ledgerPath);
  }
  if (process.platform === 'win32') return { id: 'windows-current-user-dpapi', status: () => localProtectionAvailable() ? 'available' : 'unavailable', protect: protectLocal, unprotect: unprotectLocal, cleanup: () => 'not_applicable', close() {} };
  if (process.platform === 'darwin') return new MacMcpProtection();
  return { id: 'unavailable', status: () => process.platform === 'darwin' ? 'blocked_signed_mcp_host_required' : 'explicit_secret_mount_or_secret_service_required', protect() { throw new Error('Protected credential provider unavailable'); }, unprotect() { throw new Error('Protected credential provider unavailable'); }, cleanup() { throw new Error('Protected credential provider unavailable'); }, close() {} };
}
