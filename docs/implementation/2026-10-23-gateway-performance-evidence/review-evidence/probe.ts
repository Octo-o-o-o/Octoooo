// Read-only research of product source. Writes only synthetic temporary data and this evidence directory.
import fs from 'node:fs';
import {syncBuiltinESMExports,createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {Store} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/store.js';
import {QueryAuthorization,parseQueryGrant} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/authorization.js';
import {SourceObservations} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/source-observations.js';
import {UsageFacts} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/usage-facts.js';
import {ConsistentSync} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/sync.js';
import {migratePersonalSchema} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/adapters/sqlite/personal-schema.js';
import {scanSessionTokens} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/adapters/session-tokens.js';
import {staticFile} from '/Users/wangyixiao/WorkSpace/Octoooo/apps/gateway/src/gateway/static.js';
const output:any={runtime:process.version,scope:'synthetic local SQLite/files; no production data or network',sync:[],workers:[],token:[],static:[]};
const evidence=resolve('/var/folders/g9/td5m11510gb69wv2d0wb9c280000gn/T/gateway-review-evidence-uqrgishu');
const save=()=>fs.writeFileSync(join(evidence,'probe-results.json'),JSON.stringify(output,null,2));
for(const n of [100,1000,3000]){
 const store=new Store(':memory:');
 try{
 const auth=new QueryAuthorization(store,{why:()=>null} as any),source=new SourceObservations(store,auth),usage=new UsageFacts(store),sync=new ConsistentSync(store,auth,source,usage);
 const now=new Date().toISOString();store.createPairing({code:'phone',device_id:'phone',label:'fixture',requested_at:now,expires_at:new Date(Date.now()+60000).toISOString(),approved_at:null,requested_protocol_version:null,requested_capabilities:null,requested_profile:null});
 store.approvePairing('phone','surface','web-surface',['activity:view'],randomUUID(),now);auth.rebind('phone');auth.replace('phone',parseQueryGrant({source_ids:['allowed'],activity_ids:[],source_keys:[],include_history:true}));
 store.runInTransaction(()=>{for(let i=0;i<n;i++)store.createActivity({schema_version:'1.1.0',id:randomUUID(),owner:'owner',correlation_id:randomUUID(),title:'synthetic',body:'x'.repeat(256),source:{id:'allowed',kind:'source'},urgency:'normal',sensitivity:'low',presentation_request:'full',actions:[],status:'unread',created_at:now,updated_at:now,read_at:null,dismissed_at:null,deliveries:[]});});
 let gets=0,lists=0,caps=0,projects=0;const og=store.getActivity.bind(store),ol=store.listActivities.bind(store),oc=auth.cap.bind(auth),op=auth.project.bind(auth);
 store.getActivity=(...a:any[])=>{gets++;return og(...a as [string]);};store.listActivities=(...a:any[])=>{lists++;return ol(...a as [boolean]);};auth.cap=(...a:any[])=>{caps++;return oc(...a as [string,any]);};auth.project=(...a:any[])=>{projects++;return op(...a as [string,any]);};
 const start=performance.now();let page:any,token:string|undefined,pages=0,maxPage=0;do{const t=performance.now();page=sync.snapshot('phone',50,token,now);maxPage=Math.max(maxPage,performance.now()-t);pages++;token=page.next_page??undefined;}while(!page.complete);
 const record:any={n,pages,snapshot_ms:performance.now()-start,max_page_ms:maxPage,gets,lists,caps,projects};gets=lists=caps=projects=0;
 const deltaStart=performance.now();let same=true;for(let i=0;i<10;i++){const d=sync.delta('phone',page.cursor,50,now);same&&=d.cursor===page.cursor&&d.changes.length===0;}
 record.empty_delta={calls:10,total_ms:performance.now()-deltaStart,gets,lists,caps,projects,cursor_reused:same};output.sync.push(record);save();console.log('sync',JSON.stringify(record));
 }finally{store.close();}
}
// Actual schema and literal worker queries; index experiment is confined to an in-memory DB.
{
 const store=new Store(':memory:');const db=store.database;try{migratePersonalSchema(db);
 const human=fs.readFileSync('apps/gateway/src/adapters/sqlite/human-response-worker.ts','utf8').match(/prepare\("(SELECT d.id,h.request_id[^"\n]+)"\)/)![1];
 const native=fs.readFileSync('apps/gateway/src/adapters/sqlite/personal-native-status.ts','utf8').match(/prepare\("(SELECT a.id,a.space_id[^"\n]+)"\)/)![1];
 const d=db.prepare("INSERT INTO personal_dispatches VALUES (?,?,'acknowledged',1,NULL,0)");
 const a=db.prepare("INSERT INTO personal_native_status_attempts VALUES (?,'s','c',?,0,0)");
 const h=db.prepare("INSERT INTO personal_human_attempts VALUES (?,'r',?)");
 db.prepare("INSERT INTO personal_human_requests VALUES ('r','c','s','k','reg',1,'obj',0)").run();
 db.transaction(()=>{for(let i=0;i<50000;i++){const id=String(i).padStart(8,'0');d.run(id,id);a.run(id,id);h.run(id,id);}})();
 function measure(stage:string){for(const [name,sql] of [['human',human],['native',native]]){const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all('');const stmt=db.prepare(sql);for(let i=0;i<3;i++)stmt.all('');const timings=[];for(let i=0;i<20;i++){const t=performance.now();const rows=stmt.all('');if(rows.length)throw Error('fixture expected no pending');timings.push(performance.now()-t);}output.workers.push({stage,name,terminal_rows:50000,plan,min_ms:Math.min(...timings),mean_ms:timings.reduce((x,y)=>x+y,0)/timings.length,max_ms:Math.max(...timings)});}}
 measure('current');db.exec("CREATE INDEX research_pending_dispatch ON personal_dispatches(id) WHERE state='pending'");measure('candidate_index_in_memory_only');save();console.log('workers',JSON.stringify(output.workers));
 }finally{store.close();}
}
const root=fs.mkdtempSync(join(tmpdir(),'anyvia-perf-research-'));
try{
 const project=join(root,'provider','project');fs.mkdirSync(project,{recursive:true});const now=Date.now();
 const content=JSON.stringify({type:'assistant',timestamp:new Date(now).toISOString(),usage:{input_tokens:100,output_tokens:50},padding:'x'.repeat(128*1024)})+'\n';
 for(let i=0;i<100;i++)fs.writeFileSync(join(project,i+'.jsonl'),content);
 const originalRead=fs.readFileSync;let reads=0,bytes=0;
 (fs as any).readFileSync=(file:any,...args:any[])=>{const out=(originalRead as any)(file,...args);if(String(file).startsWith(project)){reads++;bytes+=Buffer.byteLength(out);}return out;};syncBuiltinESMExports();
 try{for(let i=1;i<=2;i++){reads=bytes=0;const started=performance.now();let delay=0;const timer=new Promise<void>(r=>setTimeout(()=>{delay=performance.now()-started;r();},0));const facts=scanSessionTokens({roots:{qoderProjects:[join(root,'provider')]},now});const elapsed=performance.now()-started;await timer;output.token.push({run:i,files:100,reads,bytes,elapsed_ms:elapsed,timer_delay_ms:delay,facts: facts.map(x=>({window:x.window,value:x.value}))});}}
 finally{fs.readFileSync=originalRead;syncBuiltinESMExports();}
 const web=join(root,'web');fs.mkdirSync(join(web,'device','assets'),{recursive:true});fs.writeFileSync(join(web,'device','index.html'),'<head></head>');fs.writeFileSync(join(web,'device','assets','example-12345.js'),'x'.repeat(2*1024*1024));
 reads=bytes=0;(fs as any).readFileSync=(file:any,...args:any[])=>{const out=(originalRead as any)(file,...args);if(String(file).includes('example-12345')){reads++;bytes+=Buffer.byteLength(out);}return out;};syncBuiltinESMExports();
 try{const start=performance.now();for(let i=0;i<10;i++)staticFile('/assets/example-12345.js',new URL('file://'+web+'/'));output.static.push({requests:10,reads,bytes,elapsed_ms:performance.now()-start,fixture_asset_bytes:2*1024*1024});}finally{fs.readFileSync=originalRead;syncBuiltinESMExports();}
 save();console.log('files',JSON.stringify({token:output.token,static:output.static}));
}finally{fs.rmSync(root,{recursive:true,force:true});}
