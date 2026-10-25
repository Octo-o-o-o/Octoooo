import {expect,it} from 'vitest';
import {mkdtempSync,rmSync,readFileSync,existsSync,linkSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync,createPrivateKey,createPublicKey} from 'node:crypto';
import {PersonalExecutionPki} from '../apps/gateway/src/gateway/personal-execution-pki.js';
import {initializeHostSetup,readHostSetup} from '../apps/agent-host/src/host-setup.js';
import {readHostFile,writeHostFileExclusive,assertHostDirectory} from '../apps/agent-host/src/private-file.js';
import {integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';

it('imports a public pinned setup into a private Host home without replacing keys, another candidate or its journal',async()=>{
  const root=mkdtempSync(join(tmpdir(),'host-setup-')),ticket=generateKeyPairSync('ed25519'),now=Date.now();
  try{
    const pki=await PersonalExecutionPki.open(root,'PUBLIC-setup-installation'),identity=pki.publicIdentity(),bootstrap=pki.bootstrap({tenantId:'PUBLIC-tenant',actorId:'PUBLIC-actor',deviceId:'PUBLIC-device',authorityId:'PUBLIC-authority',authorityEpoch:'1',gatewayUrl:'https://127.0.0.1:18446',ticketIssuer:{kid:identity.installationId,publicKey:ticket.publicKey.export({format:'pem',type:'spki'}).toString(),fingerprint:integrationKeyFingerprint(ticket.publicKey)}}),home=join(root,'new-host');
    expect(()=>initializeHostSetup({home,bootstrap,expectedCaFingerprint:'00:'.repeat(31)+'00'})).toThrow('AUTH_REVOKED');expect(existsSync(home)).toBe(false);
    const first=initializeHostSetup({home,bootstrap,expectedCaFingerprint:identity.fingerprint,now});assertHostDirectory(home);
    const key=readHostFile(join(home,'enrollment.key')),publicKey=createPublicKey(createPrivateKey(key));expect(first.keyThumbprint).toBe(integrationKeyFingerprint(publicKey));expect(readHostSetup(home)).toMatchObject({tenantId:'PUBLIC-tenant',actorId:'PUBLIC-actor',authorityEpoch:'1'});
    writeHostFileExclusive(join(home,'journal.sqlite'),'PUBLIC retained journal');
    expect(initializeHostSetup({home,bootstrap,expectedCaFingerprint:identity.fingerprint,now}).keyThumbprint).toBe(first.keyThumbprint);expect(readHostFile(join(home,'enrollment.key')).equals(key)).toBe(true);
    const changed=pki.bootstrap({...bootstrap,tenantId:'PUBLIC-another-tenant'});
    expect(()=>initializeHostSetup({home,bootstrap:changed,expectedCaFingerprint:identity.fingerprint})).toThrow('TARGET_CHANGED');expect(readHostFile(join(home,'enrollment.key')).equals(key)).toBe(true);expect(readFileSync(join(home,'journal.sqlite'),'utf8')).toBe('PUBLIC retained journal');
    expect(()=>writeHostFileExclusive(join(home,'enrollment.key'),'PUBLIC must not replace')).toThrow();
    const linked=join(home,'key-alias');linkSync(join(home,'enrollment.key'),linked);try{expect(()=>readHostFile(join(home,'enrollment.key'))).toThrow();}finally{unlinkSync(linked);}
    expect(()=>initializeHostSetup({home:join(root,'expired-host'),bootstrap,expectedCaFingerprint:identity.fingerprint,now:bootstrap.expiresAt})).toThrow('AUTH_REVOKED');expect(existsSync(join(root,'expired-host'))).toBe(false);
    key.fill(0);
  }finally{rmSync(root,{recursive:true,force:true});}
});
