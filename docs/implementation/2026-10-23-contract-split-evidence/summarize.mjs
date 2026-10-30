import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const evidence='docs/implementation/2026-10-23-contract-split-evidence';
const json=p=>JSON.parse(readFileSync(p,'utf8'));
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const median=xs=>xs.toSorted((a,b)=>a-b)[Math.floor(xs.length/2)];
const sum=(xs,key)=>xs.reduce((n,r)=>n+r[key],0);
const browser=json(join(evidence,'browser-final.json'));
const session=json(join(evidence,'session-final.json'));
const summary={runtime:process.version,conditions:browser.slow,browser:[],session:[],assets:{},groups:{},verification:{}};
for(const candidate of ['baseline','candidate'])for(const slow of [false,true]){
  const rows=browser.result.filter(r=>r.candidate===candidate&&r.slow===slow);
  summary.browser.push({candidate,slow,runs:rows.length,...Object.fromEntries(['loginReadyMs','recordsMs','firstBackupMs','warmBackupMs','revisitMs'].map(k=>[k,median(rows.map(r=>r[k]))])),initialEncodedBytes:median(rows.map(r=>sum(r.initialResources,'encoded'))),initialDecodedBytes:median(rows.map(r=>sum(r.initialResources,'decoded'))),afterBackupEncodedBytes:median(rows.map(r=>sum(r.usedResources,'encoded'))),revisitTransferBytes:median(rows.map(r=>sum(r.revisitResources,'transfer')))});
}
for(const candidate of ['baseline','candidate']){
  const rows=session.result.filter(r=>r.candidate===candidate&&r.slow);
  summary.session.push({candidate,runs:rows.length,loginReadyMs:median(rows.map(r=>r.loginReadyMs)),visits:['personal','cases','human'].map(id=>({id,readyMs:median(rows.map(r=>r.visits.find(v=>v.id===id).readyMs)),encodedBytes:median(rows.map(r=>sum(r.visits.find(v=>v.id===id).resources,'encoded'))),...(id==='cases'?{writeMs:median(rows.map(r=>r.visits.find(v=>v.id===id).writeMs))}:{})}))});
}
for(const [candidate,dir] of Object.entries({baseline:'test-results/contracts-split/baseline/assets',candidate:'apps/web/dist/owner/assets'})){
 const files=readdirSync(dir).filter(f=>f.endsWith('.js'));
 const total=names=>Object.fromEntries([['decoded',''],['gzip','.gz'],['brotli','.br']].map(([k,ext])=>[k,names.reduce((n,f)=>n+statSync(join(dir,f+ext)).size,0)]));
 summary.assets[candidate]={allJavascript:total(files),ownerEntryAndDeferredValidators:total(files.filter(f=>f.startsWith('owner-')))};
}
const manifest=json('protocol/generated/manifest.json');
const hashes=manifest.outputs;
assert.ok(hashes);
for(const [path,hash] of Object.entries(hashes))assert.equal(sha(join('protocol/generated',path)),hash,path);
summary.verification.manifestFiles=Object.keys(hashes).length;
const sync=json(join(evidence,'synchronous-compatibility.json'));
for(const row of sync)assert.equal(sha(join('protocol/generated',row.path)),row.sha256,row.path);
summary.verification.synchronousEntriesByteIdentical=sync.length;
const measured=browser.result.find(r=>r.candidate==='candidate');
for(const row of measured.usedResources){const path=row.path.replace('/owner-assets/','apps/web/dist/owner/');assert.equal(statSync(path).size,row.decoded,path);assert.equal(statSync(path+'.br').size,row.encoded,path);}
summary.verification.measuredAssetNamesAndSizesMatch=true;
const groups=json('protocol/generated/browser/owner-groups.json');
for(const group of Object.values(groups))summary.groups[group]=(summary.groups[group]??0)+1;
summary.verification.generatedLazyFiles=Object.keys(hashes).filter(p=>p.includes('owner-lazy')||p.includes('owner-groups')).map(path=>({path,sha256:hashes[path]}));
writeFileSync(join(evidence,'summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log(JSON.stringify(summary,null,2));
