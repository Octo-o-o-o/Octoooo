import {expect,it} from 'vitest';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync,createPrivateKey,randomBytes} from 'node:crypto';
import {PersonalExecutionPki} from '../apps/gateway/src/gateway/personal-execution-pki.js';
import {signPersonalHostBootstrap,verifyPersonalHostBootstrap,decodePersonalHostBootstrap,type PersonalHostBootstrap} from '../protocol/src/host-bootstrap.js';
import {integrationKeyFingerprint} from '../protocol/src/integration-digest.js';

it('binds public Host setup to an externally pinned original CA, its actual Gateway and current ticket issuer',async()=>{
  const root=mkdtempSync(join(tmpdir(),'host-bootstrap-')),ticket=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
  try{
    const pki=await PersonalExecutionPki.open(root,'PUBLIC-bootstrap-installation'),identity=pki.publicIdentity(),ca=createPrivateKey(readFileSync(join(root,'host-pki','ca.key'))),now=Date.now();
    const body:Omit<PersonalHostBootstrap,'proof'>={format:'anyvia.host.bootstrap/1',installationId:identity.installationId,tenantId:'PUBLIC-tenant',actorId:'PUBLIC-actor',deviceId:'PUBLIC-device',authorityId:'PUBLIC-authority',authorityEpoch:'1',gatewayUrl:'https://127.0.0.1:18446',caCertificate:identity.certificate,caFingerprint:identity.fingerprint,ticketIssuer:{kid:identity.installationId,publicKey:ticket.publicKey.export({format:'pem',type:'spki'}).toString(),fingerprint:integrationKeyFingerprint(ticket.publicKey)},nonce:randomBytes(32).toString('base64url'),issuedAt:now,expiresAt:now+600000};
    const value=signPersonalHostBootstrap(body,ca,now);expect(verifyPersonalHostBootstrap(JSON.parse(JSON.stringify(value)),identity.fingerprint,now)).toEqual(value);expect(JSON.stringify(value)).not.toContain('PRIVATE KEY');
    expect(()=>verifyPersonalHostBootstrap(value,'00:'.repeat(31)+'00',now)).toThrow('AUTH_REVOKED');
    expect(()=>verifyPersonalHostBootstrap(value,identity.fingerprint,now+600000)).toThrow('AUTH_REVOKED');
    for(const mutate of [(v:PersonalHostBootstrap)=>{v.gatewayUrl='https://other.public.invalid';},(v:PersonalHostBootstrap)=>{v.tenantId='another-tenant';},(v:PersonalHostBootstrap)=>{v.ticketIssuer.publicKey=other.publicKey.export({format:'pem',type:'spki'}).toString();v.ticketIssuer.fingerprint=integrationKeyFingerprint(other.publicKey);}]){
      const changed=structuredClone(value);mutate(changed);expect(()=>verifyPersonalHostBootstrap(changed,identity.fingerprint,now)).toThrow('AUTH_REVOKED');
    }
    for(const change of [{gatewayUrl:'http://localhost:18446'},{gatewayUrl:'https://127.0.0.1:18446/'},{expiresAt:now+600001},{issuedAt:now+2000}])expect(()=>signPersonalHostBootstrap({...body,...change},ca,now)).toThrow('AUTH_REVOKED');
    expect(()=>signPersonalHostBootstrap(body,other.privateKey,now)).toThrow('AUTH_REVOKED');
    expect(()=>decodePersonalHostBootstrap({...value,ownerToken:'PUBLIC must be refused'})).toThrow('INVALID_REQUEST');
    expect(()=>decodePersonalHostBootstrap({...value,format:'anyvia.host.bootstrap/2'})).toThrow('INVALID_REQUEST');
  }finally{rmSync(root,{recursive:true,force:true});}
});
