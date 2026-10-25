import {createPrivateKey,createPublicKey,randomBytes,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {dirname,isAbsolute,join} from 'node:path';
import {HostError} from '@anyvia/contracts/host';
import {readPrivateFileSync,readRegularFileBuffer,ensurePrivateDirectory,writePrivateFileExclusive} from '../private-fs.js';
import {parseRecoveryRequest,parseRecoveryBundle,recoveryDigest,signRecoveryBundle,recoveryPublicFingerprint} from './pairing.js';
import type {RecoveryAuthorityConfiguration} from './main.js';

/** Runs on the authority machine under its existing owner. Only the public CSR
 * crosses machines; issuing a file does not activate a client or change a head. */
export function issueRecoveryPairBundle(home:string,requestPath:string,outputPath:string,endpoint:string,openssl:string,now=Date.now()){
  if(![home,requestPath,outputPath,openssl].every(isAbsolute))throw new HostError('INVALID_REQUEST');
  const config=JSON.parse(readPrivateFileSync(join(home,'authority.json'))) as RecoveryAuthorityConfiguration;
  if(config.format!=='anyvia.recovery-authority/1'||config.faultDomain.independentOfBusinessBackup!==true)throw new HostError('RESTORE_QUARANTINED');
  const request=parseRecoveryRequest(JSON.parse(readRegularFileBuffer(requestPath).toString('utf8')));
  if(request.createdAt>now||request.expiresAt<=now)throw new HostError('AUTH_REVOKED');
  const url=new URL(endpoint);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new HostError('INVALID_REQUEST');
  const directory=join(home,'pairing',request.requestId);ensurePrivateDirectory(directory);ensurePrivateDirectory(dirname(outputPath));
  const signing=createPrivateKey(readPrivateFileSync(config.signingKey)),authorityPublicKey=createPublicKey(signing).export({type:'spki',format:'pem'}).toString(),saved=join(directory,'bundle.json');
  if(existsSync(saved)){
    const bundle=parseRecoveryBundle(JSON.parse(readPrivateFileSync(saved)),recoveryPublicFingerprint(authorityPublicKey));if(recoveryDigest(bundle.request)!==recoveryDigest(request)||bundle.endpoint!==endpoint)throw new HostError('IDEMPOTENCY_CONFLICT');
    const serialized=readPrivateFileSync(saved);if(existsSync(outputPath)){if(readRegularFileBuffer(outputPath).toString('utf8')!==serialized)throw new HostError('IDEMPOTENCY_CONFLICT');}else writePrivateFileExclusive(outputPath,serialized);
    return{publicBundle:outputPath,requestDigest:recoveryDigest(request),authorityFingerprint:recoveryPublicFingerprint(authorityPublicKey),clientFingerprint:new X509Certificate(bundle.certificate).fingerprint256,expiresAt:bundle.expiresAt,clientPrivateKeyExported:false,activated:false};
  }
  const csr=join(directory,'client.csr'),cert=join(directory,'client.pem'),extensions=join(directory,'client.ext');
  if(existsSync(csr)){if(readPrivateFileSync(csr)!==request.clientCsr)throw new HostError('IDEMPOTENCY_CONFLICT');}else writePrivateFileExclusive(csr,request.clientCsr);
  const run=(args:string[])=>execFileSync(openssl,args,{timeout:15000,stdio:'pipe',windowsHide:true});run(['req','-in',csr,'-verify','-noout']);
  if(!existsSync(extensions))writePrivateFileExclusive(extensions,'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\nsubjectAltName=URI:urn:anyvia:recovery-client:'+request.tenantId+'\n');
  if(!existsSync(cert))run(['x509','-req','-in',csr,'-CA',config.tls.ca,'-CAkey',join(home,'authority-keys','ca.key'),'-set_serial','0x'+randomBytes(16).toString('hex'),'-out',cert,'-days','365','-sha256','-extfile',extensions]);
  const bundle=signRecoveryBundle({format:'anyvia.recovery.pair-bundle/1',request,endpoint,ca:readRegularFileBuffer(config.tls.ca).toString('utf8'),certificate:readRegularFileBuffer(cert).toString('utf8'),authorityPublicKey,faultDomain:config.faultDomain.name,issuedAt:now,expiresAt:Math.min(now+900000,request.expiresAt)},signing);
  const serialized=JSON.stringify(bundle,null,2)+'\n';writePrivateFileExclusive(saved,serialized);if(existsSync(outputPath)){if(readRegularFileBuffer(outputPath).toString('utf8')!==serialized)throw new HostError('IDEMPOTENCY_CONFLICT');}else writePrivateFileExclusive(outputPath,serialized);
  return{publicBundle:outputPath,requestDigest:recoveryDigest(request),authorityFingerprint:recoveryPublicFingerprint(authorityPublicKey),clientFingerprint:new X509Certificate(bundle.certificate).fingerprint256,expiresAt:bundle.expiresAt,clientPrivateKeyExported:false,activated:false};
}
