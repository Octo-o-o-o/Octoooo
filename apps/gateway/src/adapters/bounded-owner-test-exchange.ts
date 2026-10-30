import {createHash} from 'node:crypto';
import {existsSync,lstatSync,realpathSync,openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs';
import {dirname,join} from 'node:path';
import {HostError} from '@anyvia/contracts/host';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../private-fs.js';
import type {BoundedOwnerTestWindow} from './bounded-owner-test-window.js';

const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
/** A fixed, window-bound public-file mailbox. It is not a command/credential
 * channel: each consumer still validates the existing signed product file. */
export class BoundedOwnerTestExchange {
  readonly directory:string;private readonly identity:{dev:number;ino:number};
  constructor(private readonly window:BoundedOwnerTestWindow){
    this.directory=join(dirname(window.file),'exchange',window.spec.windowId);ensurePrivateDirectory(this.directory);
    const stat=lstatSync(this.directory);this.identity={dev:stat.dev,ino:stat.ino};this.current();
  }
  private current(){
    this.window.assertCurrent();const stat=lstatSync(this.directory);
    if(!stat.isDirectory()||stat.isSymbolicLink()||realpathSync(this.directory)!==this.directory||stat.dev!==this.identity.dev||stat.ino!==this.identity.ino||typeof process.getuid==='function'&&(stat.uid!==process.getuid()||(stat.mode&0o022)!==0))throw new HostError('AUTH_REVOKED');
    if(existsSync(join(this.directory,'owner-stop.request.json'))||existsSync(join(this.directory,'native-stop-result.json')))throw new HostError('AUTH_REVOKED');
  }
  private path(name:string){if(!/^[a-z0-9.-]+$/.test(name)||name.includes('..'))throw new HostError('INVALID_REQUEST');return join(this.directory,name);}
  private raw(name:string):Buffer|null{
    this.current();const path=this.path(name);if(!existsSync(path))return null;const before=lstatSync(path);
    if(!before.isFile()||before.isSymbolicLink()||before.size>262144||realpathSync(path)!==path||typeof process.getuid==='function'&&(before.uid!==process.getuid()||(before.mode&0o022)!==0))throw new HostError('AUTH_REVOKED');
    const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));try{const actual=fstatSync(fd);if(actual.dev!==before.dev||actual.ino!==before.ino)throw new HostError('AUTH_REVOKED');const bytes=readFileSync(fd);if(bytes.length>262144)throw new HostError('CAPACITY_EXHAUSTED');return bytes;}finally{closeSync(fd);}
  }
  readPublic(stem:string):unknown|null{
    const metaBytes=this.raw(stem+'.meta.json');if(!metaBytes)return null;
    const m=JSON.parse(metaBytes.toString('utf8'))as Record<string,unknown>,bytes=this.raw(stem+'.json');
    if(!bytes||m.format!=='anyvia.public-file-meta/1'||m.windowId!==this.window.spec.windowId||m.windowSha256!==this.window.sha256||m.fileName!==stem+'.json'||m.bytes!==bytes.length||m.sha256!==hash(bytes))throw new HostError('TARGET_CHANGED');return JSON.parse(bytes.toString('utf8'))as unknown;
  }
  writePublic(stem:string,value:unknown):void{
    this.current();const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');if(bytes.length>262144)throw new HostError('CAPACITY_EXHAUSTED');
    writePrivateFileExclusive(this.path(stem+'.json'),bytes);writePrivateFileExclusive(this.path(stem+'.meta.json'),JSON.stringify({format:'anyvia.public-file-meta/1',windowId:this.window.spec.windowId,windowSha256:this.window.sha256,fileName:stem+'.json',bytes:bytes.length,sha256:hash(bytes)})+'\n');
  }
  writeContextRequest():void{
    this.current();writePrivateFileExclusive(this.path('owner-ready.request.json'),JSON.stringify({format:'anyvia.native-test-step/1',windowId:this.window.spec.windowId,windowSha256:this.window.sha256,step:'export_context'})+'\n');
  }
  requestStop(reason:'owner'|'runtime'):void{
    this.current();writePrivateFileExclusive(this.path('owner-stop.request.json'),JSON.stringify({format:'anyvia.owner-test-stop/1',windowId:this.window.spec.windowId,windowSha256:this.window.sha256,reason})+'\n');
  }
}
