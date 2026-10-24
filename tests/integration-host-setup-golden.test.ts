import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey,verify} from 'node:crypto';
import {verifyPersonalHostBootstrap} from '../protocol/src/host-bootstrap.js';
import {verifyHostEnrollmentStart,decodeHostEnrollmentReceipt} from '../protocol/src/host-enrollment.js';
import {canonicalHost} from '../protocol/src/host.js';
const vectors=JSON.parse(readFileSync(new URL('./fixtures/contracts/host-setup.json',import.meta.url),'utf8'));
it('validates the recorded public bootstrap/enrollment/receipt and the unchanged legacy enrollment signature',()=>{
  expect(vectors.format).toBe('anyvia.host.setup.golden/1');
  expect(verifyPersonalHostBootstrap(vectors.current.bootstrap,vectors.trustedCaFingerprint,vectors.now)).toEqual(vectors.current.bootstrap);
  const current=verifyHostEnrollmentStart(vectors.current.enrollment);expect(current.value).toEqual(vectors.current.enrollment);
  expect(decodeHostEnrollmentReceipt(vectors.current.receipt).keyThumbprint).toBe(current.keyThumbprint);
  const legacy=vectors.legacy.enrollmentProof;expect(verify(null,Buffer.from(canonicalHost(legacy.input)),createPublicKey(legacy.public_key),Buffer.from(legacy.signature,'base64url'))).toBe(true);
  expect(()=>verifyHostEnrollmentStart(legacy)).toThrow('INVALID_REQUEST');
});
it('rejects every recorded unknown-major, binding-change and extra-field vector',()=>{
  expect(vectors.negative).toHaveLength(6);
  for(const row of vectors.negative){expect(()=>row.kind==='bootstrap'?verifyPersonalHostBootstrap(row.value,vectors.trustedCaFingerprint,vectors.now):row.kind==='enrollment'?verifyHostEnrollmentStart(row.value):decodeHostEnrollmentReceipt(row.value),row.reason).toThrow();}
});
