import 'reflect-metadata';
import {createPrivateKey,createPublicKey,randomBytes,webcrypto,X509Certificate as NodeCertificate} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {isIP} from 'node:net';
import {BasicConstraintsExtension,ExtendedKeyUsage,ExtendedKeyUsageExtension,KeyUsageFlags,KeyUsagesExtension,Pkcs10CertificateRequest,SubjectAlternativeNameExtension,X509CertificateGenerator,type JsonGeneralNames} from '@peculiar/x509';
import {HostError,identifier,canonicalHost} from '@anyvia/contracts/host';
import {ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive} from '../private-fs.js';
import type {CertificateIssuer} from '../adapters/host-transport/enrollment.js';
import {signPersonalHostBootstrap,type PersonalHostBootstrap} from '@anyvia/contracts/host-bootstrap';

const crypto=webcrypto as unknown as Crypto,algorithm={name:'ECDSA',namedCurve:'P-256',hash:'SHA-256'};
const pem=(bytes:ArrayBuffer)=>'-----BEGIN PRIVATE KEY-----\n'+Buffer.from(bytes).toString('base64').match(/.{1,64}/g)!.join('\n')+'\n-----END PRIVATE KEY-----\n';
async function privateKey(value:string){const key=createPrivateKey(value);if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw new HostError('RESTORE_QUARANTINED');return crypto.subtle.importKey('pkcs8',key.export({type:'pkcs8',format:'der'}),algorithm,true,['sign']);}
/** A private installation CA for the original node enrollment service. The
 * separate Recovery Authority never receives this CA or its business key. */
export class PersonalExecutionPki implements CertificateIssuer {
  private constructor(readonly home:string,readonly installationId:string,readonly hosts:readonly string[],private readonly now:()=>number){}
  static async open(home:string,installationId:string,hosts:string[]=['localhost','127.0.0.1','::1'],now:()=>number=Date.now){
    identifier(installationId);if(!hosts.length||hosts.length>16||new Set(hosts).size!==hosts.length||hosts.some(host=>!isIP(host)&&!/^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(host)))throw new HostError('INVALID_REQUEST');
    const directory=join(home,'host-pki');ensurePrivateDirectory(directory);const settings=join(directory,'identity.json'),expected={format:'anyvia.personal.host-pki/1',installationId,hosts};
    if(existsSync(settings)){if(canonicalHost(JSON.parse(readPrivateFileSync(settings)))!==canonicalHost(expected))throw new HostError('RESTORE_QUARANTINED');}else{if(['ca.key','ca.pem','server.key','server.pem'].some(name=>existsSync(join(directory,name))))throw new HostError('RESTORE_QUARANTINED');writePrivateFileExclusive(settings,JSON.stringify(expected)+'\n');}
    const pki=new PersonalExecutionPki(directory,installationId,Object.freeze([...hosts]),now);await pki.initialize();return pki;
  }
  private async key(name:string){const path=join(this.home,name+'.key');if(!existsSync(path)){if(existsSync(join(this.home,name+'.pem')))throw new HostError('RESTORE_QUARANTINED');const keys=await crypto.subtle.generateKey(algorithm,true,['sign','verify']);writePrivateFileExclusive(path,pem(await crypto.subtle.exportKey('pkcs8',keys.privateKey)));}const text=readPrivateFileSync(path);return{text,key:await privateKey(text),public:createPublicKey(createPrivateKey(text)).export({format:'der',type:'spki'})};}
  private async initialize(){
    const ca=await this.key('ca'),now=this.now(),caPath=join(this.home,'ca.pem'),issuer='CN=Anyvia Personal '+this.installationId;
    if(!existsSync(caPath)){if(existsSync(join(this.home,'server.pem')))throw new HostError('RESTORE_QUARANTINED');const certificate=await X509CertificateGenerator.create({subject:issuer,issuer,publicKey:ca.public,signingKey:ca.key,serialNumber:randomBytes(16).toString('hex'),notBefore:new Date(now-1000),notAfter:new Date(now+10*365*86400000),signingAlgorithm:algorithm,extensions:[new BasicConstraintsExtension(true,0,true),new KeyUsagesExtension(KeyUsageFlags.keyCertSign|KeyUsageFlags.cRLSign,true)]},crypto);writePrivateFileExclusive(caPath,certificate.toString('pem'));}
    const authority=new NodeCertificate(readPrivateFileSync(caPath));if(!authority.ca||!authority.checkPrivateKey(createPrivateKey(ca.text))||!authority.verify(authority.publicKey)||Date.parse(authority.validFrom)>now||Date.parse(authority.validTo)<=now)throw new HostError('RESTORE_QUARANTINED');
    const server=await this.key('server'),serverPath=join(this.home,'server.pem');
    if(!existsSync(serverPath)){const names:JsonGeneralNames=this.hosts.map(value=>({type:isIP(value)?'ip':'dns',value}));const certificate=await X509CertificateGenerator.create({subject:'CN=Anyvia Personal Host Listener',issuer,publicKey:server.public,signingKey:ca.key,serialNumber:randomBytes(16).toString('hex'),notBefore:new Date(now-1000),notAfter:new Date(Math.min(now+365*86400000,Date.parse(authority.validTo))),signingAlgorithm:algorithm,extensions:[new BasicConstraintsExtension(false,undefined,true),new KeyUsagesExtension(KeyUsageFlags.digitalSignature,true),new ExtendedKeyUsageExtension([ExtendedKeyUsage.serverAuth]),new SubjectAlternativeNameExtension(names)]},crypto);writePrivateFileExclusive(serverPath,certificate.toString('pem'));}
    const cert=new NodeCertificate(readPrivateFileSync(serverPath));if(!cert.checkPrivateKey(createPrivateKey(server.text))||!cert.verify(authority.publicKey)||Date.parse(cert.validFrom)>now||Date.parse(cert.validTo)<=now||this.hosts.some(host=>!(isIP(host)?cert.checkIP(host):cert.checkHost(host))))throw new HostError('RESTORE_QUARANTINED');
  }
  tls(){return{key:readPrivateFileSync(join(this.home,'server.key')),cert:readPrivateFileSync(join(this.home,'server.pem')),ca:readPrivateFileSync(join(this.home,'ca.pem'))};}
  publicIdentity(){const cert=new NodeCertificate(readPrivateFileSync(join(this.home,'ca.pem')));return{certificate:cert.toString(),fingerprint:cert.fingerprint256,installationId:this.installationId};}
  bootstrap(input:Omit<PersonalHostBootstrap,'format'|'installationId'|'caCertificate'|'caFingerprint'|'nonce'|'issuedAt'|'expiresAt'|'proof'>){
    const identity=this.publicIdentity(),now=this.now();
    return signPersonalHostBootstrap({...structuredClone(input),format:'anyvia.host.bootstrap/1',installationId:this.installationId,caCertificate:identity.certificate,caFingerprint:identity.fingerprint,nonce:randomBytes(32).toString('base64url'),issuedAt:now,expiresAt:now+600000},createPrivateKey(readPrivateFileSync(join(this.home,'ca.key'))),now);
  }
  async issue(tenant:string,node:string,csr:string,publicKey:string){
    identifier(tenant);identifier(node);if(Buffer.byteLength(csr)>32768)throw new HostError('INVALID_REQUEST');const request=new Pkcs10CertificateRequest(csr),expected=createPublicKey(publicKey).export({type:'spki',format:'der'});
    if(!await request.verify(crypto)||!Buffer.from(request.publicKey.rawData).equals(expected))throw new HostError('AUTH_REVOKED');return this.issueKey(tenant,node,expected);
  }
  /** Only the original EnrollmentService calls this after verifying possession
   * of the same Ed25519 key and consuming the Owner-approved pairing row. */
  async issuePublic(tenant:string,node:string,publicKey:string){
    identifier(tenant);identifier(node);const expected=createPublicKey(publicKey);if(expected.asymmetricKeyType!=='ed25519')throw new HostError('AUTH_REVOKED');return this.issueKey(tenant,node,expected.export({type:'spki',format:'der'}));
  }
  private async issueKey(tenant:string,node:string,publicKey:Buffer){
    const authority=new NodeCertificate(readPrivateFileSync(join(this.home,'ca.pem'))),key=await privateKey(readPrivateFileSync(join(this.home,'ca.key'))),now=this.now();
    if(Date.parse(authority.validFrom)>now||Date.parse(authority.validTo)<=now)throw new HostError('RESTORE_QUARANTINED');const expiresAt=Math.floor(Math.min(now+86400000,Date.parse(authority.validTo))/1000)*1000;
    const certificate=await X509CertificateGenerator.create({subject:'CN=Anyvia node '+node,issuer:authority.subject,publicKey:new Uint8Array(publicKey),signingKey:key,serialNumber:randomBytes(16).toString('hex'),notBefore:new Date(now-1000),notAfter:new Date(expiresAt),signingAlgorithm:algorithm,extensions:[new BasicConstraintsExtension(false,undefined,true),new KeyUsagesExtension(KeyUsageFlags.digitalSignature,true),new ExtendedKeyUsageExtension([ExtendedKeyUsage.clientAuth]),new SubjectAlternativeNameExtension([{type:'url',value:'urn:anyvia:'+tenant+':'+node}])]},crypto);
    return{certificate:certificate.toString('pem'),expires_at:expiresAt};
  }
}
