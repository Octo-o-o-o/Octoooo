import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readlinkSync,rmSync,symlinkSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {canonicalHost} from '@anyvia/contracts/host';
import {decodeBoundedOwnerSuccessorPermit} from '../apps/gateway/src/modules/shared/bounded-owner-successor.js';
import {BoundedOwnerTestWindow,type BoundedOwnerTestWindowSpec} from '../apps/gateway/src/adapters/bounded-owner-test-window.js';
import {boundedSuccessorRuntimeAnchors,boundedSuccessorSourceAnchors,createBoundedSuccessorCandidateVerifier} from '../apps/gateway/src/adapters/bounded-owner-successor-candidate.js';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/integration-bounded-successor-public.json',import.meta.url),'utf8')) as {bindings:BoundedOwnerTestWindowSpec['boundedTestAuthorization']['bindings'];permit:ReturnType<typeof decodeBoundedOwnerSuccessorPermit>;digest:string;canonical:string};
const hash=(value:string|Buffer)=>'sha256:'+createHash('sha256').update(value).digest('hex');

it('matches the public canonical UTF-8 successor bytes and digest',()=>{const p=decodeBoundedOwnerSuccessorPermit(fixture.permit);expect(integrationDigest(p)).toBe(fixture.digest);expect(canonicalHost(p)).toBe(fixture.canonical);});
it.each(['extra-field','extra-attempt','extra-cost','same-operation','long-expiry','changed-text']as const)('rejects a malformed public permit: %s',kind=>{
  const p=structuredClone(fixture.permit);
  if(kind==='extra-field')Reflect.set(p,'ignoreGoal',true);
  if(kind==='extra-attempt')Reflect.set(p.approval,'maximumProviderAttempts',2);
  if(kind==='extra-cost')Reflect.set(p.approval,'additionalCostMicros','40000');
  if(kind==='same-operation')p.operationId=p.original.operationId;
  if(kind==='long-expiry')p.expiresAt++;
  if(kind==='changed-text')p.approval.text+=' change';
  expect(()=>decodeBoundedOwnerSuccessorPermit(p)).toThrow();
});

type Manifest={format:string;root:string;files:Array<{path:string;bytes:number;sha256:string}>;links:Array<{path:string;target:string}>};
function files(adjust?:(s:{dir:string;sourceDir:string;runtimeDir:string;sourceManifest:Manifest;runtimeManifest:Manifest;facts:NonNullable<Parameters<typeof createBoundedSuccessorCandidateVerifier>[1]>})=>void){
  const dir=mkdtempSync(join(tmpdir(),'anyvia-successor-candidate-')),sourceDir=join(dir,'source'),runtimeDir=join(dir,'runtime');
  const make=(root:string,names:readonly string[]):Manifest=>({format:'anyvia.bounded-candidate-manifest/2',root,links:[],files:names.map(path=>{const data='PUBLIC '+path+'\n',file=join(root,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,data);return{path,bytes:Buffer.byteLength(data),sha256:hash(data)};})});
  const sourceManifest=make(sourceDir,boundedSuccessorSourceAnchors),runtimeManifest=make(runtimeDir,[...boundedSuccessorRuntimeAnchors,'node.exe','node_modules/public-package/index.js']);
  const entry=join(runtimeDir,'apps/gateway/dist/adapters/bounded-owner-successor-candidate.js'),facts={entryFile:entry,mainFile:join(runtimeDir,'apps/gateway/dist/index.js'),execPath:join(runtimeDir,'node.exe'),execArgv:[] as string[],nodeOptions:undefined as string|undefined,nodePath:undefined as string|undefined,moduleSearchPaths:[join(runtimeDir,'node_modules'),join(dir,'node_modules')]};
  adjust?.({dir,sourceDir,runtimeDir,sourceManifest,runtimeManifest,facts});
  const rawSource=JSON.stringify(sourceManifest),rawRuntime=JSON.stringify(runtimeManifest),source=join(dir,'source.json'),runtime=join(dir,'runtime.json');writeFileSync(source,rawSource);writeFileSync(runtime,rawRuntime);
  const permit=structuredClone(fixture.permit);permit.candidate.anyviaSourceDigest=hash(rawSource);permit.candidate.anyviaRuntimeDigest=hash(rawRuntime);
  const spec:BoundedOwnerTestWindowSpec={format:'anyvia.owner-test-window/1',windowId:'f1100000-0000-4000-8000-000000000006',ownerStartAuthorized:true,startAtMs:permit.issuedAt,hardStopAtMs:permit.expiresAt,successorCandidateFiles:{sourceManifest:source,runtimeManifest:runtime},boundedTestAuthorization:{format:'anyvia.bounded-test-authorization/1',enabled:true,source:{kind:'explicit_owner_chat',threadId:permit.approval.threadId,turnId:permit.approval.turnId},bindings:fixture.bindings,previousApprovalDigest:'0'.repeat(64),predecessorInvite:{inviteId:'PUBLIC-prior',inviteDigest:integrationDigest('PUBLIC-prior')},successor:permit,limits:{maximumControlCalls:16,maximumCostMicros:'20000',validationCampaignId:'PUBLIC-campaign',validationMaximumCalls:128,validationMaximumTokens:1000000,maximumNewTasks:1,maximumProviderAttempts:1,maximumOutputTokens:256,thinking:'disabled',sdkRetries:0,fallback:false,finalRequestReview:'native_human_90s_with_5s_admission'}}};
  let wall=permit.issuedAt,monotonic=1000;
  const file=join(dir,'window.json'),bytes=JSON.stringify(spec);writeFileSync(file,bytes,{mode:0o600});const window=new BoundedOwnerTestWindow(file,hash(bytes).slice(7),()=>wall,()=>monotonic);
  return{dir,sourceDir,runtimeDir,entry,facts,manifest:sourceManifest,source,runtime,permit,window,setClock:(elapsed:number,kind:'wall'|'monotonic')=>{if(kind==='wall')wall=permit.issuedAt+elapsed;else monotonic=1000+elapsed;},close:()=>rmSync(dir,{recursive:true,force:true})};
}
it('hashes complete independent candidates and refuses an unrelated loaded entry',()=>{const f=files();try{createBoundedSuccessorCandidateVerifier(f.window,f.facts)(f.permit.candidate);expect(()=>createBoundedSuccessorCandidateVerifier(f.window,{...f.facts,entryFile:join(f.dir,'other.js')})(f.permit.candidate)).toThrow('TARGET_CHANGED');}finally{f.close();}});
it.each(['member','manifest','replacement','candidate','added-file','added-directory','deleted-file','dependency'])('latches candidate %s drift even if original bytes return',kind=>{const f=files();try{
  const check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);check(f.permit.candidate);const original=readFileSync(f.entry);
  if(kind==='member')writeFileSync(f.entry,'PUBLIC two\n');
  if(kind==='manifest')writeFileSync(f.source,JSON.stringify(f.manifest)+' ');
  if(kind==='replacement'){unlinkSync(f.entry);writeFileSync(f.entry,original);}
  if(kind==='added-file')writeFileSync(join(f.runtimeDir,'unlisted.js'),'PUBLIC injected');
  if(kind==='added-directory')mkdirSync(join(f.runtimeDir,'extra'));
  if(kind==='deleted-file')unlinkSync(f.entry);
  if(kind==='dependency')writeFileSync(join(f.runtimeDir,'node_modules/public-package/index.js'),'PUBLIC drift');
  const changed=kind==='candidate'?{...f.permit.candidate,anyviaSourceDigest:integrationDigest('PUBLIC-wrong')}:f.permit.candidate;
  expect(()=>check(changed)).toThrow();writeFileSync(f.entry,original);expect(()=>check(f.permit.candidate)).toThrow('AUTH_REVOKED');expect(()=>createBoundedSuccessorCandidateVerifier(f.window,f.facts)(f.permit.candidate)).toThrow('AUTH_REVOKED');
}finally{f.close();}});
it.each(['omitted-dependency','unlisted-file','missing-source-authority','missing-runtime-authority','same-root','source-only-entry','outside-executable','outside-main','extra-loader','node-options','node-path','manifest-v1']as const)('rejects incomplete or unrelated candidate coverage: %s',kind=>{
  const f=files(s=>{
    if(kind==='omitted-dependency')s.runtimeManifest.files=s.runtimeManifest.files.filter(x=>!x.path.includes('public-package'));
    if(kind==='unlisted-file')writeFileSync(join(s.runtimeDir,'unlisted.js'),'PUBLIC omitted');
    if(kind==='missing-source-authority'){const path='apps/gateway/src/adapters/sqlite/personal-dispatch.ts';unlinkSync(join(s.sourceDir,path));s.sourceManifest.files=s.sourceManifest.files.filter(x=>x.path!==path);}
    if(kind==='missing-runtime-authority'){const path='apps/gateway/dist/adapters/sqlite/personal-dispatch.js';unlinkSync(join(s.runtimeDir,path));s.runtimeManifest.files=s.runtimeManifest.files.filter(x=>x.path!==path);}
    if(kind==='same-root')Object.assign(s.runtimeManifest,structuredClone(s.sourceManifest));
    if(kind==='source-only-entry')s.facts.entryFile=join(s.sourceDir,'apps/gateway/src/adapters/bounded-owner-successor-candidate.ts');
    if(kind==='outside-executable')s.facts.execPath=process.execPath;
    if(kind==='outside-main')s.facts.mainFile=join(s.dir,'external.js');
    if(kind==='extra-loader')s.facts.execArgv=['--import','tsx'];
    if(kind==='node-options')s.facts.nodeOptions='--import=tsx';
    if(kind==='node-path')s.facts.nodePath=s.sourceDir;
    if(kind==='manifest-v1')s.runtimeManifest.format='anyvia.bounded-candidate-manifest/1';
  });try{const check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);expect(()=>check(f.permit.candidate)).toThrow();expect(()=>check(f.permit.candidate)).toThrow('AUTH_REVOKED');}finally{f.close();}
});
it.each(['internal','external','unlisted','wrong-target']as const)('binds directory link topology: %s',kind=>{
  const f=files(s=>{const link=join(s.runtimeDir,'package-link'),target=kind==='external'?s.sourceDir:join(s.runtimeDir,'node_modules/public-package');symlinkSync(target,link,'junction');if(kind!=='unlisted')s.runtimeManifest.links.push({path:'package-link',target:kind==='wrong-target'?'different':readlinkSync(link)});});
  try{const check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);if(kind==='internal'){check(f.permit.candidate);const link=join(f.runtimeDir,'package-link');unlinkSync(link);symlinkSync(join(f.runtimeDir,'apps/gateway'),link,'junction');expect(()=>check(f.permit.candidate)).toThrow('TARGET_CHANGED');}else expect(()=>check(f.permit.candidate)).toThrow();}finally{f.close();}
});
it('rechecks elapsed time after candidate verification and latches expiration',()=>{const f=files();try{
  const original=f.window.assertCurrent.bind(f.window);let calls=0;f.window.assertCurrent=()=>{if(++calls===2)f.setClock(2400000,'monotonic');original();};
  const check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);expect(()=>check(f.permit.candidate)).toThrow('AUTH_REVOKED');f.setClock(0,'monotonic');expect(()=>check(f.permit.candidate)).toThrow('AUTH_REVOKED');
}finally{f.close();}});
it.each(['existing','appearing']as const)('rejects an %s external Node module search directory',kind=>{const f=files();try{
  const external=join(f.dir,'node_modules'),check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);
  if(kind==='appearing')check(f.permit.candidate);
  mkdirSync(external);expect(()=>check(f.permit.candidate)).toThrow('TARGET_CHANGED');rmSync(external,{recursive:true});expect(()=>createBoundedSuccessorCandidateVerifier(f.window,f.facts)(f.permit.candidate)).toThrow('AUTH_REVOKED');
}finally{f.close();}});
it('latches changed process module lookup facts',()=>{const f=files();try{
  const check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);check(f.permit.candidate);f.facts.moduleSearchPaths.push(join(f.dir,'new-global-modules'));
  expect(()=>check(f.permit.candidate)).toThrow('TARGET_CHANGED');
}finally{f.close();}});
it.each(['wall','monotonic']as const)('stops successor admission at minute40 by %s time and cannot reopen',kind=>{const f=files();try{
  f.window.assertCurrent();expect(f.window.workStopAtMs).toBe(f.permit.issuedAt+2400000);f.setClock(2400000,kind);
  expect(()=>f.window.assertCurrent()).toThrow('AUTH_REVOKED');f.setClock(0,kind);expect(()=>f.window.assertCurrent()).toThrow('AUTH_REVOKED');
}finally{f.close();}});
it.each(['same-directory','other-directory']as const)('keeps closed window identity when copied to %s',kind=>{const f=files();try{
  f.window.close();const parent=kind==='same-directory'?f.dir:join(f.dir,'another');mkdirSync(parent,{recursive:true});
  const alias=join(parent,'renamed-window.json');writeFileSync(alias,readFileSync(f.window.file),{mode:0o600});
  expect(()=>new BoundedOwnerTestWindow(alias,f.window.sha256,()=>f.permit.issuedAt,()=>1000)).toThrow('AUTH_REVOKED');
}finally{f.close();}});
it('occupies successor admission before candidate checking and refuses a second process',()=>{const f=files();try{
  const alias=join(f.dir,'second-process.json');writeFileSync(alias,readFileSync(f.window.file),{mode:0o600});
  expect(()=>new BoundedOwnerTestWindow(alias,f.window.sha256,()=>f.permit.issuedAt,()=>1000)).toThrow();
  f.window.assertCurrent();
}finally{f.close();}});
it('retains exclusive admission when persisting stop fails',()=>{const f=files();try{
  Reflect.set(f.window,'persistClosed',()=>{throw new Error('PUBLIC injected stop-write failure');});
  expect(()=>f.window.close()).toThrow('PUBLIC injected stop-write failure');expect(()=>f.window.assertCurrent()).toThrow('AUTH_REVOKED');
  const parent=join(f.dir,'other-directory');mkdirSync(parent);const alias=join(parent,'window.json');writeFileSync(alias,readFileSync(f.window.file),{mode:0o600});
  expect(()=>new BoundedOwnerTestWindow(alias,f.window.sha256,()=>f.permit.issuedAt,()=>1000)).toThrow();
}finally{f.close();}});
it('retains stop after candidate bytes return and the window file moves',()=>{const f=files();try{
  const original=readFileSync(f.entry),check=createBoundedSuccessorCandidateVerifier(f.window,f.facts);check(f.permit.candidate);writeFileSync(f.entry,'PUBLIC changed candidate');
  expect(()=>check(f.permit.candidate)).toThrow();writeFileSync(f.entry,original);
  const parent=join(f.dir,'other-directory');mkdirSync(parent);const alias=join(parent,'window.json');writeFileSync(alias,readFileSync(f.window.file),{mode:0o600});
  expect(()=>new BoundedOwnerTestWindow(alias,f.window.sha256,()=>f.permit.issuedAt,()=>1000)).toThrow('AUTH_REVOKED');
}finally{f.close();}});
it('requires the immutable external anchor before successor admission',()=>{const f=files();try{
  const value=JSON.parse(readFileSync(f.window.file,'utf8'));delete value.successorCandidateFiles;const bytes=JSON.stringify(value),file=join(f.dir,'missing-anchor.json');writeFileSync(file,bytes,{mode:0o600});
  expect(()=>new BoundedOwnerTestWindow(file,hash(bytes).slice(7),()=>f.permit.issuedAt,()=>1000)).toThrow('AUTH_REVOKED');
}finally{f.close();}});
