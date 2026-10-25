import {existsSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';

interface PrivatePublisher {publish(source:string,destination:string,inode:string,device:number):void}
let binding:PrivatePublisher|undefined;
/** The package release manifest authenticates the adjacent binary and build
 * manifest. Development uses one explicit local candidate, never a global
 * native module or an environment-selected implementation. */
export function hostPrivatePublisher():PrivatePublisher{
  if(binding)return binding;
  const adjacent=existsSync(fileURLToPath(new URL('./anyvia-private-publish.node',import.meta.url))),binary=new URL(adjacent?'./anyvia-private-publish.node':'../../../artifacts/host-native/private-publish-1/anyvia-private-publish.node',import.meta.url),manifest=new URL(adjacent?'./private-publish-manifest.json':'../../../artifacts/host-native/private-publish-1/private-publish-manifest.json',import.meta.url);
  const value=JSON.parse(readFileSync(manifest,'utf8')) as Record<string,unknown>;
  if(value.format!=='anyvia.host.private-publication/1'||value.version!=='1.0.0-local.1'||value.platform!==process.platform||value.arch!==process.arch||value.abi!==process.versions.modules||value.napi!==8||Number(process.versions.napi)<8||value.binary!=='anyvia-private-publish.node'||value.guarantee!=='ATOMIC_NO_REPLACE_COMPLETE_STAGING_FILE'||typeof value.binarySha256!=='string'||!/^[a-f0-9]{64}$/.test(value.binarySha256)||createHash('sha256').update(readFileSync(binary)).digest('hex')!==value.binarySha256)throw new HostError('CAPABILITY_UNVERIFIED');
  const require=createRequire(import.meta.url),loaded=(adjacent?require('./anyvia-private-publish.node'):require('../../../artifacts/host-native/private-publish-1/anyvia-private-publish.node')) as Partial<PrivatePublisher>;
  if(typeof loaded.publish!=='function')throw new HostError('CAPABILITY_UNVERIFIED');
  binding=loaded as PrivatePublisher;return binding;
}
