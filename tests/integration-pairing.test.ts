import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { verifyIntegrationPairingInvite, verifyIntegrationPairingApproval } from '../protocol/src/integration-digest.js';
const f = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json', import.meta.url), 'utf8')).pairing;
it('requires externally pinned keys, exact invitation binding, subset scope and the live original grant deadline', () => {
  const keys = new Map([['golden-gateway', createPublicKey(f.pinnedGatewayKey)]]), host = createPublicKey(f.pinnedHostKey), instance = createPublicKey(f.pinnedInstanceKey);
  verifyIntegrationPairingInvite(f.invite, keys, host, f.now);
  verifyIntegrationPairingApproval(f.approval, f.invite, instance, f.originalGrantExpiresAt, f.now);
  // Reimport is possible after the invitation expires if native approval happened
  // within that invitation and the original Personal authorization is still live.
  verifyIntegrationPairingApproval(f.approval, f.invite, instance, f.originalGrantExpiresAt, f.invite.expiresAt + 1);
  expect(() => verifyIntegrationPairingInvite(f.invite, new Map(), host, f.now)).toThrow('AUTH_REVOKED');
  expect(() => verifyIntegrationPairingApproval(f.approval, f.invite, generateKeyPairSync('ed25519').publicKey, f.originalGrantExpiresAt, f.now)).toThrow('AUTH_REVOKED');
  expect(() => verifyIntegrationPairingApproval(f.approval, f.invite, instance, f.approval.grantExpiresAt - 1, f.now)).toThrow('AUTH_REVOKED');
  for (const n of f.negative) expect(() => verifyIntegrationPairingApproval(n.approval, f.invite, instance, f.originalGrantExpiresAt, f.now), n.reason).toThrow();
});
