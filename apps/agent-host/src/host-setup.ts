import {createPrivateKey,createPublicKey,generateKeyPairSync} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join,isAbsolute,resolve} from 'node:path';
import {HostError,canonicalHost} from '@anyvia/contracts/host';
import {verifyPersonalHostBootstrap,decodePersonalHostBootstrap,type PersonalHostBootstrap} from '@anyvia/contracts/host-bootstrap';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {assertHostDirectory,createHostDirectory,readHostFile,writeHostFileExclusive} from './private-file.js';

interface SetupReceipt {format:'anyvia.host.setup/1';bootstrapDigest:string;caFingerprint:string;gatewayUrl:string;installationId:string;tenantId:string;actorId:string;deviceId:string;authorityId:string;authorityEpoch:string}
function receiptFor(bootstrap:PersonalHostBootstrap):SetupReceipt{return{format:'anyvia.host.setup/1',bootstrapDigest:integrationDigest(bootstrap),caFingerprint:bootstrap.caFingerprint,gatewayUrl:bootstrap.gatewayUrl,installationId:bootstrap.installationId,tenantId:bootstrap.tenantId,actorId:bootstrap.actorId,deviceId:bootstrap.deviceId,authorityId:bootstrap.authorityId,authorityEpoch:bootstrap.authorityEpoch};}
/** Import is a local trust/setup operation only. The Host key is generated in
 * its own private home. Owner approval and Native scoped pairing remain later
 * steps; importing a public file cannot enable model/tool execution. */
export function initializeHostSetup(input:{home:string;bootstrap:unknown;expectedCaFingerprint:string;now?:number}){
  const bootstrap=verifyPersonalHostBootstrap(input.bootstrap,input.expectedCaFingerprint,input.now),home=resolve(input.home);
  if(!isAbsolute(input.home)||input.home!==home)throw new HostError('INVALID_REQUEST');
  const expected=receiptFor(bootstrap);
  if(!existsSync(home))createHostDirectory(home);else assertHostDirectory(home);
  const receipt=join(home,'host-setup.json'),keyPath=join(home,'enrollment.key'),publicPath=join(home,'enrollment.pub');
  if(existsSync(receipt)){if(canonicalHost(JSON.parse(readHostFile(receipt).toString('utf8')))!==canonicalHost(expected))throw new HostError('TARGET_CHANGED');}
  else{
    // A directory from another installation or an older manual setup must not
    // be silently rebound. Preserve its candidate, keys and journals.
    if(['enrollment.key','enrollment.pub','journal.sqlite','host-enrollment.json','pairing-state.json'].some(name=>existsSync(join(home,name))))throw new HostError('TARGET_CHANGED');
    writeHostFileExclusive(receipt,canonicalHost(expected)+'\n');
  }
  const fixed=(path:string,value:string)=>{if(existsSync(path)){if(readHostFile(path).toString('utf8')!==value)throw new HostError('TARGET_CHANGED');}else writeHostFileExclusive(path,value);};
  fixed(join(home,'bootstrap.json'),canonicalHost(bootstrap)+'\n');
  if(!existsSync(keyPath))writeHostFileExclusive(keyPath,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}));
  const privateKey=createPrivateKey(readHostFile(keyPath));if(privateKey.asymmetricKeyType!=='ed25519')throw new HostError('AUTH_REVOKED');
  const publicKey=createPublicKey(privateKey),publicPem=publicKey.export({format:'pem',type:'spki'}).toString();
  fixed(publicPath,publicPem);fixed(join(home,'gateway-ca.pem'),bootstrap.caCertificate);fixed(join(home,'gateway-ticket.pub'),bootstrap.ticketIssuer.publicKey);
  return{home,keyThumbprint:integrationKeyFingerprint(publicKey),gatewayUrl:bootstrap.gatewayUrl,tenantId:bootstrap.tenantId,bootstrap:structuredClone(bootstrap)};
}

/** Recovery may inspect the retained public setup receipt after its import
 * deadline; starting a new pairing still needs a live bootstrap envelope. */
export function readHostSetup(home:string):SetupReceipt{
  assertHostDirectory(home);const value=JSON.parse(readHostFile(join(home,'host-setup.json')).toString('utf8')) as SetupReceipt;
  if(value.format!=='anyvia.host.setup/1'||Object.keys(value).sort().join(',')!=='actorId,authorityEpoch,authorityId,bootstrapDigest,caFingerprint,deviceId,format,gatewayUrl,installationId,tenantId')throw new HostError('AUTH_REVOKED');
  const envelope=decodePersonalHostBootstrap(JSON.parse(readHostFile(join(home,'bootstrap.json')).toString('utf8')));
  const original=verifyPersonalHostBootstrap(envelope,value.caFingerprint,envelope.issuedAt);
  if(canonicalHost(value)!==canonicalHost(receiptFor(original)))throw new HostError('AUTH_REVOKED');
  return value;
}
export type HostSetupBootstrap=PersonalHostBootstrap;
