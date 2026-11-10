import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,readdirSync,readlinkSync,readSync,realpathSync,type BigIntStats} from 'node:fs';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {closedObject,HostError} from '@anyvia/contracts/host';
import type {BoundedOwnerSuccessorPermit} from '../modules/shared/bounded-owner-successor.js';
import type {BoundedOwnerTestWindow} from './bounded-owner-test-window.js';

const gatewayAuthorities=['index','gateway','adapters/bounded-owner-successor-candidate','adapters/bounded-owner-test-window','adapters/sqlite/personal-bounded-owner-successor','adapters/sqlite/personal-bounded-owner-goal','adapters/sqlite/personal-bounded-owner-test','adapters/sqlite/personal-dispatch','adapters/sqlite/personal-integration','adapters/sqlite/personal-integration-pairing','adapters/sqlite/personal-integration-renewal','gateway/personal-execution','gateway/personal-bounded-owner-test-driver','modules/shared/bounded-owner-successor'];
/** These anchors supplement exhaustive enumeration; they do not claim that a
 * partial source export proves the provenance of a compiled runtime. */
export const boundedSuccessorSourceAnchors=Object.freeze(['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','.node-version','tsconfig.json','apps/gateway/package.json','apps/gateway/tsconfig.json','protocol/package.json','protocol/src/host.ts','protocol/src/integration-digest.ts','scripts/build-legacy-entrypoints.mjs',...gatewayAuthorities.map(p=>'apps/gateway/src/'+p+'.ts')]);
export const boundedSuccessorRuntimeAnchors=Object.freeze(['package.json','apps/gateway/package.json','protocol/package.json','protocol/generated/node/host.js','protocol/generated/node/integration-digest.js',...gatewayAuthorities.map(p=>'apps/gateway/dist/'+p+'.js')]);
type RuntimeFacts={entryFile:string;mainFile:string;execPath:string;execArgv:readonly string[];nodeOptions:string|undefined;nodePath:string|undefined;moduleSearchPaths:readonly string[]};
function runtimeFacts():RuntimeFacts{
  const entryFile=fileURLToPath(import.meta.url),mainFile=process.argv[1]??'';
  if(!isAbsolute(mainFile))throw new HostError('AUTH_REVOKED');
  return{entryFile,mainFile,execPath:process.execPath,execArgv:process.execArgv,nodeOptions:process.env.NODE_OPTIONS,nodePath:process.env.NODE_PATH,moduleSearchPaths:[...new Set([entryFile,mainFile].flatMap(p=>createRequire(p).resolve.paths('@anyvia/contracts/host')??[]))]};
}
type NodeStamp={kind:'file'|'directory'|'link';stamp:string;target?:string;resolved?:string};
const hash=(bytes:Buffer)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const identity=(s:BigIntStats)=>[s.dev,s.ino,s.mode,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
const inside=(root:string,file:string)=>{const p=relative(root,file);return p!==''&&!p.startsWith('..'+sep)&&p!=='..'&&!isAbsolute(p);};
const sameTree=(a:Map<string,NodeStamp>,b:Map<string,NodeStamp>)=>a.size===b.size&&[...a].every(([p,s])=>JSON.stringify(s)===JSON.stringify(b.get(p)));
function ordinary(file:string){const s=lstatSync(file,{bigint:true});if(!s.isFile()||s.isSymbolicLink()||realpathSync(file)!==file)throw new HostError('AUTH_REVOKED');return identity(s);}
function openOrdinary(file:string){
  const before=ordinary(file),fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  if(!fstatSync(fd).isFile()||identity(fstatSync(fd,{bigint:true}))!==before){closeSync(fd);throw new HostError('TARGET_CHANGED');}
  return{fd,before,check:()=>{if(identity(fstatSync(fd,{bigint:true}))!==before||ordinary(file)!==before)throw new HostError('TARGET_CHANGED');}};
}
function tree(root:string):Map<string,NodeStamp>{
  if(!isAbsolute(root)||resolve(root)!==root||realpathSync(root)!==root)throw new HostError('AUTH_REVOKED');
  const nodes=new Map<string,NodeStamp>();
  const walk=(file:string)=>{
    if(nodes.size>=200000)throw new HostError('AUTH_REVOKED');
    const s=lstatSync(file,{bigint:true}),stamp=identity(s);
    if(s.isSymbolicLink()){
      const target=readlinkSync(file),resolved=realpathSync(file);
      if(!inside(root,resolved)||resolved===dirname(file)||inside(resolved,file))throw new HostError('AUTH_REVOKED');
      nodes.set(file,{kind:'link',stamp,target,resolved});
      if(identity(lstatSync(file,{bigint:true}))!==stamp)throw new HostError('TARGET_CHANGED');
    }else if(s.isFile())nodes.set(file,{kind:'file',stamp});
    else if(s.isDirectory()){
      nodes.set(file,{kind:'directory',stamp});
      for(const name of readdirSync(file))walk(resolve(file,name));
      if(identity(lstatSync(file,{bigint:true}))!==stamp)throw new HostError('TARGET_CHANGED');
    }else throw new HostError('AUTH_REVOKED');
  };
  walk(root);
  if(nodes.get(root)?.kind!=='directory')throw new HostError('AUTH_REVOKED');
  for(const node of nodes.values())if(node.kind==='link'&&!['file','directory'].includes(nodes.get(node.resolved!)?.kind??''))throw new HostError('AUTH_REVOKED');
  return nodes;
}
function memberPath(root:string,value:unknown){
  if(typeof value!=='string'||!value||isAbsolute(value)||value.includes('\\')||value.split('/').some(p=>p==='..'||p==='.'||!p)||value.includes(':')||Array.from(value).some(c=>c.charCodeAt(0)<32))throw new HostError('AUTH_REVOKED');
  const file=resolve(root,value);if(!inside(root,file))throw new HostError('AUTH_REVOKED');return file;
}
function manifest(file:string,expected:string){
  if(!isAbsolute(file)||resolve(file)!==file)throw new HostError('AUTH_REVOKED');
  const handle=openOrdinary(file);let bytes:Buffer;
  try{if(fstatSync(handle.fd).size>16*1024*1024)throw new HostError('AUTH_REVOKED');bytes=readFileSync(handle.fd);handle.check();}finally{closeSync(handle.fd);}
  if(hash(bytes)!==expected)throw new HostError('TARGET_CHANGED');
  const m=closedObject(JSON.parse(bytes.toString('utf8')),['format','root','files','links']);
  if(m.format!=='anyvia.bounded-candidate-manifest/2'||typeof m.root!=='string'||!Array.isArray(m.files)||!m.files.length||m.files.length>100000||!Array.isArray(m.links)||m.links.length>100000)throw new HostError('AUTH_REVOKED');
  const root=m.root,nodes=tree(root),seen=new Set<string>(),buffer=Buffer.alloc(1024*1024);
  if(file===root||inside(root,file))throw new HostError('AUTH_REVOKED');
  for(const raw of m.files){
    const e=closedObject(raw,['path','bytes','sha256']),member=memberPath(root,e.path);
    if(seen.has(member)||nodes.get(member)?.kind!=='file'||!Number.isSafeInteger(e.bytes)||Number(e.bytes)<0||typeof e.sha256!=='string'||!/^sha256:[a-f0-9]{64}$/.test(e.sha256))throw new HostError('AUTH_REVOKED');seen.add(member);
    const h=openOrdinary(member);
    try{
      if(h.before!==nodes.get(member)!.stamp||fstatSync(h.fd).size!==e.bytes)throw new HostError('TARGET_CHANGED');
      const digest=createHash('sha256');let count=0,read:number;
      while((read=readSync(h.fd,buffer,0,buffer.length,null))!==0){count+=read;if(count>Number(e.bytes))throw new HostError('TARGET_CHANGED');digest.update(buffer.subarray(0,read));}
      h.check();if(count!==e.bytes||'sha256:'+digest.digest('hex')!==e.sha256)throw new HostError('TARGET_CHANGED');
    }finally{closeSync(h.fd);}
  }
  for(const raw of m.links){
    const e=closedObject(raw,['path','target']),member=memberPath(root,e.path),node=nodes.get(member);
    if(seen.has(member)||node?.kind!=='link'||typeof e.target!=='string'||node.target!==e.target)throw new HostError('AUTH_REVOKED');seen.add(member);
  }
  if([...nodes].some(([p,s])=>s.kind!=='directory'&&!seen.has(p)))throw new HostError('TARGET_CHANGED');
  if(ordinary(file)!==handle.before||!sameTree(nodes,tree(root)))throw new HostError('TARGET_CHANGED');
  return{file,stamp:handle.before,root,nodes};
}
/** Only a complete isolated public export and executable bundle can opt in.
 * Files and link wiring are pinned in the manifests; directory identities also
 * latch later additions/deletions. Production facts come from this process.
 * Explicit synthetic facts exist solely for isolated filesystem tests. */
export function createBoundedSuccessorCandidateVerifier(window:BoundedOwnerTestWindow,syntheticFacts?:RuntimeFacts){
  let checked:{candidate:string;facts:string;manifests:ReturnType<typeof manifest>[]} |null=null,failed=false;
  return(candidate:BoundedOwnerSuccessorPermit['candidate']):void=>{
    try{
      if(failed)throw new HostError('AUTH_REVOKED');window.assertCurrent();
      const paths=window.spec.successorCandidateFiles;if(!paths||!window.spec.boundedTestAuthorization.successor)throw new HostError('AUTH_REVOKED');
      const encoded=JSON.stringify(candidate),facts=syntheticFacts??runtimeFacts(),encodedFacts=JSON.stringify(facts);
      if(!checked){
        const source=manifest(paths.sourceManifest,candidate.anyviaSourceDigest),runtime=manifest(paths.runtimeManifest,candidate.anyviaRuntimeDigest),manifests=[source,runtime];
        if(source.root===runtime.root||inside(source.root,runtime.root)||inside(runtime.root,source.root)||manifests.some(m=>manifests.some(n=>inside(m.root,n.file))))throw new HostError('TARGET_CHANGED');
        if(boundedSuccessorSourceAnchors.some(p=>source.nodes.get(resolve(source.root,p))?.kind!=='file')||boundedSuccessorRuntimeAnchors.some(p=>runtime.nodes.get(resolve(runtime.root,p))?.kind!=='file'))throw new HostError('TARGET_CHANGED');
        if(facts.execArgv.length||facts.nodeOptions||facts.nodePath||facts.entryFile!==resolve(runtime.root,'apps/gateway/dist/adapters/bounded-owner-successor-candidate.js')||[facts.entryFile,facts.mainFile,facts.execPath].some(p=>!isAbsolute(p)||resolve(p)!==p||!inside(runtime.root,p)||runtime.nodes.get(p)?.kind!=='file'))throw new HostError('TARGET_CHANGED');
        checked={candidate:encoded,facts:encodedFacts,manifests};
      }
      if(checked.candidate!==encoded||checked.facts!==encodedFacts)throw new HostError('TARGET_CHANGED');
      // Node also searches ancestors and global locations without NODE_PATH.
      // A missing bundled dependency must fail, never load from those places.
      for(const path of facts.moduleSearchPaths){
        if(!isAbsolute(path)||resolve(path)!==path)throw new HostError('AUTH_REVOKED');
        if(inside(checked.manifests[1]!.root,path))continue;
        try{lstatSync(path);throw new HostError('TARGET_CHANGED');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
      }
      for(const m of checked.manifests)if(ordinary(m.file)!==m.stamp||!sameTree(m.nodes,tree(m.root)))throw new HostError('TARGET_CHANGED');
      // Full candidate validation can take time; it must not extend admission.
      window.assertCurrent();
    }catch(error){failed=true;window.close();throw error;}
  };
}
