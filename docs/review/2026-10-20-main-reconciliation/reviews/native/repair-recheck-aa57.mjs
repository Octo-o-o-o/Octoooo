import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const sha='aa57b2f243b81a6086a381edcd1601ffc504be09';
const root='surfaces/mobile/harmonyos/entry/src/main/ets/';
const source=execFileSync('git',['show',`${sha}:${root}pages/Index.ets`],{encoding:'utf8'});
const method=name=>{const m=source.match(new RegExp('  private '+name+'\\([\\s\\S]*?\\n  }'));if(!m)throw Error(name);return m[0];};
let serial=0;
const util={generateRandomUUID:()=>`00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`,TextEncoder:class{encodeInto(v){return new TextEncoder().encode(v);}},TextDecoder:class{decodeToString(v){return new TextDecoder().decode(v);}}};
const methods=['invalidateVoice','voicePick','voiceProject','voiceConfirm','refreshVoicePending','submitProject','retryVoicePending','sendProjectBody','voiceSend'];
const code=`class Candidate {
voiceEpoch=1;queueEpoch=1;voiceAttemptCancelled=false;voiceAttempt='old';voiceTurn='old-turn';
voiceCapture={cancel:()=>{}};voiceTimer=-1;queueTimer=-1;voiceText='';state={connected:true,mock:false};
voiceProjects=[{id:'project-B',workspace_revision:'rev-B'}];voiceSessions=[];voiceQueue=[];voiceLines=[];
voiceCatalogNote='';voiceSession='';voiceTargetId='anyvia';voiceTargetLabel='';voiceConfirmId='confirmation';
voiceConfirmPrompt='private prompt';voicePicker=false;voicePhase='ready';voiceElapsed=0;voiceLevel=0;
voiceSteer=false;voiceConversation='conversation';voiceStatus='';client;foreground=true;voicePendingLabel='';
prefStore={getSync:()=>''};voicePending;
pushVoiceLine(role,text,source){this.voiceLines.push({role,text,source});}
armQueuePoll(){};submitAssistant(){throw Error('Unexpected assistant');}
${methods.map(method).join('\n')}
} exports.Candidate=Candidate;`;
const run=code=>{const exports={};vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,util,clearTimeout,clearInterval,asset});return exports;};
let entries=new Map(),fail='';let writes=[];
const asset={Tag:{ALIAS:'alias',SECRET:'secret',RETURN_TYPE:'return',ACCESSIBILITY:'access',SYNC_TYPE:'sync',CONFLICT_RESOLUTION:'conflict'},ReturnType:{ALL:1},Accessibility:{DEVICE_UNLOCKED:1},SyncType:{NEVER:0},ConflictResolution:{THROW_ERROR:1},ErrorCode:{NOT_FOUND:404},
querySync(q){if(fail==='locked')throw {code:423};const key=new TextDecoder().decode(q.get('alias'));if(!entries.has(key))throw {code:404};return [new Map([['secret',entries.get(key)]])];},
addSync(q){const key=new TextDecoder().decode(q.get('alias'));const value=q.get('secret');if(value.length>1024)throw Error('secret limit');if(entries.has(key))throw Error('exists');if(fail==='part'&&key.endsWith(':1'))throw Error('disk full');entries.set(key,value);writes.push(key);},
removeSync(q){entries.delete(new TextDecoder().decode(q.get('alias')));}};
const pendingSource=execFileSync('git',['show',`${sha}:${root}model/VoicePending.ets`],{encoding:'utf8'}).replace(/^import .*\r?\n/gm,'');
const {VoicePendingStore}=run(pendingSource);const {Candidate}=run(code);
const flush=()=>new Promise(setImmediate);const cases=[];const check=(name,pass,details)=>{cases.push({name,pass,details});if(!pass)throw Error(name);};
function ui(){const x=new Candidate();x.voicePending=new VoicePendingStore();return x;}
let resolve;const gate=new Promise(r=>resolve=r);const late=ui();late.client={assistantConfirm:()=>gate};late.voiceConfirm('yes');late.foreground=false;late.invalidateVoice();resolve({text:'OLD PRIVATE RESPONSE'});await flush();check('late confirmation after background does not refill projection',late.voiceLines.length===0,late.voiceLines);
entries=new Map();let posts=[];const x=ui();x.voiceSession='session-A';x.voiceTargetId='project-A';x.client={agentBindingId:()=> 'binding-A',agentPost:(_,s)=>{posts.push(JSON.parse(s));return Promise.reject(Error('response lost'));},agentOriginal:async()=>null};x.voicePick('project-B','Project B',true);x.voiceText='immutable '.repeat(350);x.voiceSend();await flush();check('new project clears old session and sends project B',posts[0]?.project_id==='project-B'&&posts[0]?.session_id===undefined,posts[0]);
const original=JSON.stringify(posts[0]);const saved=JSON.stringify(x.voicePending.load());const firstId=posts[0].request_id;const before=posts.length;x.voiceText='different edited draft';x.voiceSend();await flush();check('unknown original blocks independent new submission and keeps current edit',posts.length===before&&x.voiceText==='different edited draft'&&JSON.stringify(x.voicePending.load())===saved,{posts:posts.length,text:x.voiceText});
x.retryVoicePending();await flush();check('explicit lookup 404 retries exact immutable original identity and text',posts.length===2&&JSON.stringify(posts[1])===original,{firstId,retriedId:posts[1]?.request_id});
x.client.agentOriginal=async()=>({session_id:'accepted-session'});x.retryVoicePending();await flush();check('found original clears pending without POST',posts.length===2&&x.voicePending.load()===null,{posts:posts.length,session:x.voiceSession});
entries=new Map();posts=[];const mismatch=ui();mismatch.client={agentBindingId:()=> 'binding-A',agentPost:(_,s)=>{posts.push(JSON.parse(s));return Promise.reject(Error('lost'));}};mismatch.voicePick('project-B','Project B',true);mismatch.voiceText='private';mismatch.voiceSend();await flush();mismatch.client={agentBindingId:()=> 'binding-B',agentOriginal:async()=>null,agentPost:()=>{throw Error('cross binding send');}};mismatch.retryVoicePending();await flush();check('different binding cannot reconcile or resend original',posts.length===1&&mismatch.voicePending.load()?.bindingId==='binding-A',mismatch.voiceStatus);
fail='locked';const locked=ui();locked.client={agentBindingId:()=> 'binding-A',agentPost:()=>{throw Error('must not send');}};locked.voicePick('project-B','Project B',true);locked.voiceText='retain while locked';locked.voiceSend();check('non-NOT_FOUND credential-store error blocks overwrite and send',locked.voiceText==='retain while locked',locked.voiceStatus);fail='';
entries=new Map();writes=[];const store=new VoicePendingStore();const record={version:1,bindingId:'binding-A',targetLabel:'Project B',body:{request_id:'request-A',project_id:'project-B',workspace_revision:'r',text:'多字节'.repeat(500)}};store.save(record);check('large UTF8 record uses <=1KiB immutable parts and marker last',JSON.stringify(store.load())===JSON.stringify(record)&&writes.at(-1)==='anyvia-project-voice-pending-v1'&&writes.length>2,{parts:writes.length-1});
let refused=false;try{store.save({...record,body:{...record.body,text:'changed'}});}catch{refused=true;}check('store rejects mutation of unresolved record',refused&&store.load().body.text===record.body.text);
entries=new Map();fail='part';let failed=false;try{new VoicePendingStore().save(record);}catch{failed=true;}fail='';check('incomplete pre-marker part write does not expose pending record',failed&&new VoicePendingStore().load()===null,{remaining:entries.size});
const transportSource=execFileSync('git',['show',`${sha}:${root}model/SurfaceClient.ets`],{encoding:'utf8'});
const requestMethod=transportSource.match(/  private async request\([\s\S]*?\n  }/)[0];
let completeRequest;let destroyed=0;
const http={createHttp:()=>({request:()=>new Promise(r=>completeRequest=r),destroy:()=>destroyed++}),RequestMethod:{DELETE:'DELETE',POST:'POST',GET:'GET'},HttpDataType:{STRING:1}};
const transportExports={};
const requestCode=`class HttpFailure extends Error { constructor(status){super(String(status));this.status=status;} } class RequestCandidate { state={mock:false};credentials={token:'synthetic',deviceId:'device'};endpoint='https://synthetic.invalid';generation=1;requests=[];readOnly=false;${requestMethod}} exports.RequestCandidate=RequestCandidate;`;
vm.runInNewContext(ts.transpileModule(requestCode,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports:transportExports,http});
const transport=new transportExports.RequestCandidate();const pendingTransport=transport.request('/v2/agent-input/request?request_id=synthetic');transport.generation++;
completeRequest({responseCode:200,result:'{"session_id":"stale"}'});let staleRejected=false;try{await pendingTransport;}catch{staleRejected=true;}
check('actual request rejects settled reply after generation invalidation and destroys HTTP handle',staleRejected&&destroyed===1&&transport.requests.length===0,{staleRejected,destroyed,remainingRequests:transport.requests.length});
const result={candidate:sha,mode:'actual ETS methods/classes transpiled; synthetic OS AssetStore and client transports; no native device claim',cases};
writeFileSync('artifacts/review-native-docs-c94bff67/repair-recheck-aa57.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
