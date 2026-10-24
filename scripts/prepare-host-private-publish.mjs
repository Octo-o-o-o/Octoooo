import {existsSync,readFileSync,cpSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {buildHostPrivatePublisher} from './build-host-private-publish.mjs';
const root=resolve(import.meta.dirname,'..'),output=join(root,'artifacts/host-native/private-publish-1'),manifestPath=join(output,'private-publish-manifest.json'),hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex');
if(!existsSync(output))buildHostPrivatePublisher(output);
// An incomplete or changed native candidate is preserved for diagnosis. A new
// implementation must choose a new version/path rather than replace it.
const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
if(manifest.format!=='anyvia.host.private-publication/1'||manifest.version!=='1.0.0-local.1'||manifest.platform!==process.platform||manifest.arch!==process.arch||manifest.abi!==process.versions.modules||manifest.napi!==8||Number(process.versions.napi)<8||manifest.binary!=='anyvia-private-publish.node'||hash(join(output,manifest.binary))!==manifest.binarySha256||hash(join(root,manifest.source))!==manifest.sourceSha256||manifest.commonHeader&&hash(join(root,manifest.commonHeader))!==manifest.commonHeaderSha256)throw Error('Native publication candidate changed; preserve it and build a new explicit version');
const destination=join(root,'apps/agent-host/dist');mkdirSync(destination,{recursive:true});
for(const file of [manifest.binary,'private-publish-manifest.json'])cpSync(join(output,file),join(destination,file));
process.stdout.write(JSON.stringify({format:manifest.format,version:manifest.version,platform:manifest.platform,arch:manifest.arch,napi:manifest.napi,binarySha256:manifest.binarySha256,manifestSha256:hash(manifestPath)})+'\n');
